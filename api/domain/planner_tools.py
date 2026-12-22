"""Tools for the Storm Planner agent: read the storm, build a patrol plan, check it, hand it to a person.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Nothing in this file calls a language model or knows which one is asking. A tool is a name, a description, a typed
input and a method that returns plain data, so another front end (an MCP server, a test, a script) can use the same set.

What keeps a plan honest is here, in code:
  * every probability comes from the trained model (scoring._score_frame), scored in memory and never saved
  * the goal is written down as typed requirements before the first plan, and locked once a plan exists
  * every plan is checked against those requirements, and one that fails a check cannot be submitted
  * the text that goes with a plan may only use numbers, names and procedures that the tools returned
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import criticality, evals, guardrails, rag, scoring
from .generators import SCENARIOS
from .topology import ZONES

Zone = Literal["Bayou North", "Cypress Creek", "Katy Prairie", "Sugar Land South", "Pinewood Heights", "Spring Woods",
               "Gulf Coast East", "Clear Lake"]
SiteType = Literal["hospital", "life_support", "emergency_911", "water", "shelter"]
RankBy = Literal["customers", "priority", "probability"]
ZONE_NAMES: list[str] = [z[0] for z in ZONES]
DEFAULT_CREWS, DEFAULT_LINES_PER_CREW, MAX_CREWS = 12, 8, 60
MAX_PLANS = 8
PLURAL = {"hospital": "hospitals", "life_support": "life-support customers", "emergency_911": "911 centres",
          "water": "water plants", "shelter": "shelters"}


class ToolError(ValueError):
    """The call was understood but refused. The message says what to change."""


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ZoneCrews(_In):
    zone: Zone
    crews: int = Field(ge=1, le=MAX_CREWS)


class Requirements(_In):
    """The goal as facts that code can check. Leave a field out when the goal does not ask for it."""
    crews: int = Field(ge=0, le=MAX_CREWS, description=f"Crews in total, including any held in reserve. Use {DEFAULT_CREWS} only when the goal gives no number.")
    segments_per_crew: int = Field(DEFAULT_LINES_PER_CREW, ge=1, le=20, description="Power lines one crew can patrol before the storm.")
    keep_in_reserve: int = Field(0, ge=0, le=MAX_CREWS, description="Crews that must stay unassigned.")
    first_site_types: list[SiteType] = Field(default_factory=list, description="Site types whose at-risk lines must all be in the plan and be patrolled first.")
    crews_by_zone: list[ZoneCrews] = Field(default_factory=list, description="Fewest crews that must work only in this zone.")
    avoid_zones: list[Zone] = Field(default_factory=list, description="Zones the officer names that no crew may enter. A wind limit goes in max_gust_mph only, not here.")
    max_gust_mph: float | None = Field(None, gt=0, le=200, description="No crew in a zone whose peak forecast gust is above this.")
    max_zones_per_crew: int | None = Field(None, ge=1, le=8, description="Most zones one crew may cover.")
    min_customers_covered: float | None = Field(None, gt=0, description="Fewest expected customer interruptions on patrolled lines.")
    min_percent_covered: float | None = Field(None, gt=0, le=100, description="Smallest share, in percent, of all expected customer interruptions on at-risk lines.")
    assumptions: list[str] = Field(default_factory=list, max_length=5, description="Anything you had to assume because the goal does not say, one short sentence each.")


class NoInput(_In):
    pass


class RiskInput(_In):
    group_by: Literal["zone", "feeder"] = "zone"
    zones: list[Zone] = Field(default_factory=list, description="Only these zones. Empty means all.")


class FindInput(_In):
    zones: list[Zone] = Field(default_factory=list)
    feeder_ids: list[str] = Field(default_factory=list, max_length=40)
    site_types: list[SiteType] = Field(default_factory=list, description="Only lines that serve these site types.")
    min_probability: float = Field(scoring.FLAG_THRESHOLD, ge=0, le=1)
    sort_by: RankBy = "customers"
    limit: int = Field(10, ge=1, le=25)


class SitesInput(_In):
    site_types: list[SiteType] = Field(default_factory=list, description="Empty means all types.")


class ExplainInput(_In):
    segment_id: str = Field(description="Such as SEG-0080.")


class SearchInput(_In):
    query: str = Field(min_length=3, max_length=200)


class Team(_In):
    """A group of crews with one job. Teams choose lines in the order you list them, and a line is only used once."""
    purpose: str = Field(min_length=3, max_length=80, description="The team's job, such as 'Hospital lines'.")
    crews: int = Field(ge=1, le=MAX_CREWS)
    zones: list[Zone] = Field(default_factory=list, description="Only lines in these zones. Empty means any zone that is not excluded.")
    feeder_ids: list[str] = Field(default_factory=list, max_length=40)
    site_types: list[SiteType] = Field(default_factory=list, description="Only lines that serve these site types.")
    segment_ids: list[str] = Field(default_factory=list, max_length=200, description="Only these lines.")
    rank_by: RankBy = Field("customers", description="customers = probability x customers. priority = the same times the critical-site weight. probability = most likely to fail.")
    one_zone_per_crew: bool = Field(False, description="Keep each crew in one zone. Less driving, sometimes fewer customers covered.")


class BuildInput(_In):
    teams: list[Team] = Field(min_length=1, max_length=12)
    exclude_zones: list[Zone] = Field(default_factory=list, description="Zones that no team may use.")
    fill_spare_capacity: bool = Field(True, description="Give crews with room left the next best lines, within the exclusions and the zones-per-crew limit.")


class SubmitInput(_In):
    plan_id: str = Field(description="Such as v2.")
    summary: str = Field(min_length=20, max_length=700, description="Two to four plain sentences for the duty officer: what the plan does and why it fits the goal. Only numbers that tools returned.")
    tradeoffs: list[str] = Field(default_factory=list, max_length=4, description="What the plan gives up, one sentence each.")
    procedures: list[str] = Field(default_factory=list, max_length=5, description="Ids of procedures you looked up and relied on, such as SOP-003.")


class CannotMeetInput(_In):
    reason: str = Field(min_length=20, max_length=600, description="Plain sentences: which requirement cannot be met and what the tools showed.")
    closest_plan_id: str | None = Field(None, description="The plan that came closest, if one was built.")
    suggestions: list[str] = Field(default_factory=list, max_length=3, description="Changes to the goal that would make a plan possible.")


@dataclass(frozen=True)
class Tool:
    name: str
    label: str  # for people
    description: str  # for the model
    input: type[BaseModel]
    run: Callable[["Toolbox", Any], dict]
    ends_run: bool = False


@dataclass
class Plan:
    id: str
    strategy: dict
    lines: pd.DataFrame  # one row per patrolled line: crew, stop, team and the scored columns
    checks: list[dict]
    metrics: dict
    change: dict | None

    @property
    def ok(self) -> bool:
        return all(c["ok"] for c in self.checks)


@dataclass
class Toolbox:
    """One run's view of one storm. Tools read it and add plans to it. Nothing here writes to the database."""
    storm_id: str
    goal: str
    requirements: Requirements | None = None
    plans: dict[str, Plan] = field(default_factory=dict)
    outcome: dict | None = None
    procedures: dict[str, str] = field(default_factory=dict)
    refused_submissions: int = 0
    _numbers: list[float] = field(default_factory=list)

    def __post_init__(self) -> None:
        if self.storm_id not in SCENARIOS or self.storm_id == "normal":
            raise ValueError(f"Unknown storm '{self.storm_id}'")
        self._numbers += numbers_in(self.goal)
        frame = scoring.build_scoring_frame(self.storm_id)
        self.features = frame
        df = scoring._score_frame(frame, self.storm_id, "planner", explain=False)
        self.degraded = bool(df.degraded_no_weather.iat[0])
        self.unscored = int(df.unscored_reason.notna().sum())
        self.scores = df
        df = df[df.unscored_reason.isna()].copy()
        df["gust"] = df.zone.map(dict(zip(frame.zone, frame.forecast_max_wind_gust)))
        crit = df.segment_id.map(criticality.for_segment)
        df["site"] = [c["critical_site"] if c else None for c in crit]
        df["site_type"] = [c["critical_type"] if c else None for c in crit]
        df["weight"] = [c["criticality_weight"] if c else 1.0 for c in crit]
        df["customers_rank"] = df.expected_customer_impact
        df["priority_rank"] = df.expected_customer_impact * df.weight
        df["probability_rank"] = df.calibrated_prob
        # The same rule as the ranked patrol plan: 25% for ordinary lines, 10% for lines that serve a critical site.
        df["at_risk"] = df.calibrated_prob >= np.where(df.site.notna(), criticality.CRITICAL_THRESHOLD, scoring.FLAG_THRESHOLD)
        self.lines = df.set_index("segment_id", drop=False).rename_axis(None)
        self.total_expected = float(df[df.at_risk].expected_customer_impact.sum())

    # ------------------------------------------------------------------ running a tool
    def call(self, name: str, args: dict[str, Any]) -> dict:
        """Check the input and run the tool. Raises ToolError with a message the caller can act on."""
        tool = BY_NAME.get(name) or BY_NAME.get(name.lower())
        if tool is None:
            raise ToolError(f"There is no tool called '{name}'. The tools are: {', '.join(BY_NAME)}.")
        try:
            parsed = tool.input.model_validate(args)
        except ValidationError as e:
            raise ToolError("The input is not valid. " + " ".join(
                f"{'.'.join(map(str, x['loc'])) or 'input'}: {x['msg']}." for x in e.errors()[:5])) from e
        result = tool.run(self, parsed)
        self._numbers += numbers_in(json.dumps(result))
        return result

    # ------------------------------------------------------------------ the goal
    def set_requirements(self, r: Requirements) -> dict:
        if self.plans:
            raise ToolError("Requirements are locked once a plan exists, so a plan cannot be made to pass by weakening the goal. "
                            "Change the plan, or call report_cannot_meet.")
        stated = crews_stated(self.goal)
        if stated and r.crews not in stated:
            raise ToolError(f"The goal gives {_list([str(n) for n in sorted(stated)], 'or')} as the number of crews, not {r.crews}.")
        if not stated:
            if r.crews != DEFAULT_CREWS:
                raise ToolError(f"The goal gives no number of crews. Use the default, {DEFAULT_CREWS}.")
            note = f"The goal does not say how many crews there are, so {DEFAULT_CREWS} are assumed."
            r.assumptions = [note, *[a for a in r.assumptions if "crew" not in a.lower()]][:5]
        if r.keep_in_reserve > r.crews:
            raise ToolError("More crews are kept in reserve than there are.")
        self.requirements = r
        available = r.crews - r.keep_in_reserve
        clash = sorted({z.zone for z in r.crews_by_zone} & set(r.avoid_zones))
        return {"recorded": r.model_dump(exclude_defaults=True), "crews_available": available,
                "most_lines_that_can_be_patrolled": available * r.segments_per_crew,
                **({"conflict": f"{_list(clash)} must have crews and must be avoided."} if clash else {})}

    def _need(self) -> Requirements:
        if self.requirements is None:
            raise ToolError("Call set_requirements first, so the plan can be checked against the goal.")
        return self.requirements

    # ------------------------------------------------------------------ reading the storm
    def get_forecast(self, _: NoInput) -> dict:
        fc = scoring.scenario_forecast(self.storm_id).sort_values("forecast_max_wind_gust", ascending=False)
        return {"storm": SCENARIOS[self.storm_id]["name"], "window": "next 72 hours, peak values",
                "zones": [{"zone": z.zone, "peak_gust_mph": round(z.forecast_max_wind_gust), "rain_mm": round(z.forecast_rainfall_mm),
                           "lightning_per_sq_km": round(z.forecast_lightning_density, 1)} for z in fc.itertuples()],
                "note": "Patrols finish before the storm arrives. No crew works in winds above 45 mph (SOP-006).",
                **({"warning": "The weather feed is down, so risk comes from the backup model without weather."} if self.degraded else {})}

    def get_risk_summary(self, q: RiskInput) -> dict:
        df = self.lines[self.lines.at_risk]
        if q.zones:
            df = df[df.zone.isin(q.zones)]
        key = "zone" if q.group_by == "zone" else "feeder_id"
        g = df.groupby(key).agg(at_risk_lines=("segment_id", "count"), expected=("expected_customer_impact", "sum"),
                                worst=("calibrated_prob", "max"), zone=("zone", "first")).sort_values("expected", ascending=False)
        rows = [{q.group_by: k, **({"zone": r.zone} if q.group_by == "feeder" else {}), "at_risk_lines": int(r.at_risk_lines),
                 "expected_customers_out": round(r.expected), "highest_probability": _pct(r.worst)} for k, r in g.head(15).iterrows()]
        return {"at_risk_lines": int(len(df)), "expected_customers_out": round(df.expected_customer_impact.sum()), f"{q.group_by}s": rows,
                **({"more_not_shown": len(g) - 15} if len(g) > 15 else {}),
                **({"lines_without_a_score": self.unscored} if self.unscored else {})}

    def find_segments(self, q: FindInput) -> dict:
        df = self._select(q.zones, q.feeder_ids, q.site_types, [])
        df = df[df.calibrated_prob >= q.min_probability].sort_values([f"{q.sort_by}_rank", "segment_id"], ascending=[False, True])
        return {"found": int(len(df)), "expected_customers_out": round(df.expected_customer_impact.sum()),
                "lines": [_line(r) for r in df.head(q.limit).itertuples()]}

    def list_critical_sites(self, q: SitesInput) -> dict:
        out = []
        for s in criticality.registry()["sites"]:
            if q.site_types and s["type"] not in q.site_types:
                continue
            own = self.lines[self.lines.site == s["name"]]
            out.append({"site": s["name"], "type": s["type"], "feeder": s["feeder_id"], "zone": own.zone.iat[0] if len(own) else None,
                        "lines": [{"segment_id": r.segment_id, "probability": _pct(r.calibrated_prob), "at_risk": bool(r.at_risk)}
                                  for r in own.itertuples()]})
        return {"sites": out, "at_risk_rule": f"A line that serves a critical site counts as at risk from {criticality.CRITICAL_THRESHOLD:.0%}, other lines from {scoring.FLAG_THRESHOLD:.0%}."}

    def explain_segment(self, q: ExplainInput) -> dict:
        if q.segment_id not in self.lines.index:
            raise ToolError(f"There is no scored line called {q.segment_id}.")
        row = self.features[self.features.segment_id == q.segment_id]
        r = scoring._score_frame(row, self.storm_id, "planner").iloc[0]
        return {**_line(self.lines.loc[q.segment_id]), "reasons": json.loads(r.top_reasons)}

    def search_procedures(self, q: SearchInput) -> dict:
        hits = rag.search(q.query, 3)
        self.procedures.update({h["doc_id"]: h["title"] for h in hits})
        return {"procedures": [{"id": h["doc_id"], "title": h["title"], "text": h["text"]} for h in hits]}

    def _select(self, zones: list[str], feeders: list[str], sites: list[str], segments: list[str]) -> pd.DataFrame:
        df = self.lines
        if unknown := sorted(set(feeders) - set(df.feeder_id)) + sorted(set(segments) - set(df.index)):
            raise ToolError(f"These do not exist or have no score: {', '.join(unknown[:8])}.")
        for column, wanted in (("zone", zones), ("feeder_id", feeders), ("site_type", sites), ("segment_id", segments)):
            if wanted:
                df = df[df[column].isin(wanted)]
        return df

    # ------------------------------------------------------------------ building a plan
    def build_plan(self, b: BuildInput) -> dict:
        req = self._need()
        if len(self.plans) >= MAX_PLANS:
            raise ToolError(f"{MAX_PLANS} plans have been built, which is the limit. Submit one that passed, or call report_cannot_meet.")
        size, taken = req.segments_per_crew, set()
        stops: list[dict] = []
        crews: list[dict] = []
        teams = []
        for t in b.teams:
            df = self._select(t.zones, t.feeder_ids, t.site_types, t.segment_ids)
            df = df[df.at_risk & ~df.zone.isin(b.exclude_zones) & ~df.segment_id.isin(taken)]
            df = df.sort_values([f"{t.rank_by}_rank", "segment_id"], ascending=[False, True])
            limit = 1 if t.one_zone_per_crew else req.max_zones_per_crew
            groups = _split(df, t.crews, size, limit, f"{t.rank_by}_rank")
            for lines in groups:
                crews.append({"team": t.purpose, "lines": list(lines), "limit": limit, "rank": f"{t.rank_by}_rank"})
                taken.update(lines)
            teams.append({"team": t.purpose, "crews": t.crews, "matching_lines": int(len(df)), "own_lines": sum(map(len, groups))})
        if b.fill_spare_capacity:
            for c in crews:
                self._fill(c, size, taken, set(b.exclude_zones))
        first = set(req.first_site_types)
        for i, c in enumerate(crews, 1):
            rows = self.lines.loc[c["lines"]]
            rows = rows.assign(_first=~rows.site_type.isin(first)).sort_values(["_first", "zone", "feeder_id", c["rank"]], ascending=[True, True, True, False])
            stops += [{"crew": i, "stop": n, "team": c["team"], "segment_id": s} for n, s in enumerate(rows.segment_id, 1)]
        lines = pd.DataFrame(stops, columns=["crew", "stop", "team", "segment_id"]).merge(self.lines.reset_index(drop=True), on="segment_id", how="left")
        n_crews = sum(t.crews for t in b.teams)
        checks = self.check(lines, n_crews)  # crews left without a line still count against the limit
        plan = Plan(f"v{len(self.plans) + 1}", b.model_dump(), lines, checks, self.measure(lines), None)
        previous = next(reversed(self.plans.values()), None)
        plan.change = _change(previous, plan) if previous else None
        self.plans[plan.id] = plan
        return {"plan_id": plan.id, "passes_every_check": plan.ok, "checks": checks, "totals": plan.metrics, "teams": teams,
                "crews": self.crew_rows(plan), **({"change_from_" + previous.id: plan.change} if previous else {})}

    def _fill(self, crew: dict, size: int, taken: set[str], excluded: set[str]) -> None:
        pool = self.lines[self.lines.at_risk & ~self.lines.zone.isin(excluded) & ~self.lines.segment_id.isin(taken)]
        pool = pool.sort_values([crew["rank"], "segment_id"], ascending=[False, True])
        zones = set(self.lines.loc[crew["lines"]].zone)
        for r in pool.itertuples():
            if len(crew["lines"]) >= size:
                break
            if crew["limit"] and r.zone not in zones and len(zones) >= crew["limit"]:
                continue
            zones.add(r.zone)
            crew["lines"].append(r.segment_id)
            taken.add(r.segment_id)

    def check(self, lines: pd.DataFrame, crews: int) -> list[dict]:
        """Every hard limit, worked out from the plan's own lines. No model is involved."""
        r = self._need()
        out: list[dict] = []

        def add(id: str, label: str, ok: bool, detail: str) -> None:
            out.append({"id": id, "check": label, "ok": bool(ok), "detail": detail})

        available = r.crews - r.keep_in_reserve
        add("crews", f"Uses at most {_n(available, 'crew')}" + (f", {r.keep_in_reserve} of {r.crews} kept in reserve" if r.keep_in_reserve else ""),
            crews <= available, f"{_n(crews, 'crew')} used")
        most = int(lines.groupby("crew").size().max()) if len(lines) else 0
        add("load", f"At most {_n(r.segments_per_crew, 'line')} per crew", most <= r.segments_per_crew, f"Busiest crew has {most}")
        add("lines", "Every line exists, is at risk and is used once",
            len(lines) > 0 and not lines.segment_id.duplicated().any() and bool(lines.at_risk.fillna(False).all()), _n(len(lines), "line") + " planned")
        if r.first_site_types:
            must = self.lines[self.lines.at_risk & self.lines.site_type.isin(r.first_site_types)]
            missing = sorted(set(must.segment_id) - set(lines.segment_id))
            late = 0
            for _, g in lines.sort_values("stop").groupby("crew"):
                is_first = g.site_type.isin(r.first_site_types).tolist()
                late += is_first != sorted(is_first, reverse=True)
            names = _list([PLURAL[t] for t in r.first_site_types])
            detail = f"{len(must) - len(missing)} of {len(must)} at-risk lines covered" if len(must) else "None of these lines is at risk in this storm"
            if missing:
                detail += f". Missing: {', '.join(missing[:6])}"
            if late:
                detail += f". {_n(late, 'crew')} would reach them after other lines"
            add("first", f"Lines for {names} come first", not missing and not late, detail)
        only = lines.groupby("crew").zone.agg(lambda z: z.iat[0] if z.nunique() == 1 else None) if len(lines) else pd.Series(dtype=object)
        for z in r.crews_by_zone:
            n = int((only == z.zone).sum())
            add(f"zone:{z.zone}", f"At least {_n(z.crews, 'crew')} only in {z.zone}", n >= z.crews, _n(n, "crew"))
        if r.avoid_zones:
            n = int(lines.zone.isin(r.avoid_zones).sum())
            add("avoid", f"Nobody in {_list(r.avoid_zones)}", n == 0, f"{_n(n, 'line')} there")
        if r.max_gust_mph is not None:
            hit = lines[lines.gust > r.max_gust_mph]
            add("gust", f"No zone with gusts above {r.max_gust_mph:g} mph", hit.empty,
                f"{_n(len(hit), 'line')} in {_list(sorted(hit.zone.unique()))}" if len(hit) else
                f"Highest is {round(lines.gust.max())} mph" if len(lines) else "No lines")
        if r.max_zones_per_crew:
            n = int(lines.groupby("crew").zone.nunique().max()) if len(lines) else 0
            add("zones", f"At most {_n(r.max_zones_per_crew, 'zone')} per crew", n <= r.max_zones_per_crew, f"Widest crew covers {n}")
        covered = float(lines.expected_customer_impact.sum())
        if r.min_customers_covered:
            add("customers", f"Covers at least {r.min_customers_covered:,.0f} expected customers", covered >= r.min_customers_covered, f"{covered:,.0f} covered")
        if r.min_percent_covered:
            share = 100 * covered / self.total_expected if self.total_expected else 0
            add("percent", f"Covers at least {r.min_percent_covered:g}% of expected customers", share >= r.min_percent_covered, f"{share:.0f}% covered")
        return out

    def measure(self, lines: pd.DataFrame) -> dict:
        r = self._need()
        crews = int(lines.crew.nunique())
        covered = float(lines.expected_customer_impact.sum())
        must = self.lines[self.lines.at_risk & self.lines.site.notna()]
        left = self.lines[self.lines.at_risk & ~self.lines.segment_id.isin(lines.segment_id)]
        return {"crews_used": crews, "crews_held_back": max(0, r.crews - crews), "lines_planned": int(len(lines)),
                "unused_places": max(0, crews * r.segments_per_crew - len(lines)),
                "expected_customers_covered": round(covered),
                "percent_of_expected_customers": round(100 * covered / self.total_expected) if self.total_expected else 0,
                "critical_site_lines_covered": int(must.segment_id.isin(lines.segment_id).sum()), "critical_site_lines_at_risk": int(len(must)),
                "at_risk_lines_not_patrolled": int(len(left)), "expected_customers_not_covered": round(left.expected_customer_impact.sum())}

    def crew_rows(self, plan: Plan) -> list[dict]:
        return [{"crew": int(c), "team": g.team.iat[0], "zones": sorted(g.zone.unique()), "lines": int(len(g)),
                 "expected_customers": round(g.expected_customer_impact.sum())} for c, g in plan.lines.groupby("crew")]

    # ------------------------------------------------------------------ ending the run
    def submit_plan(self, s: SubmitInput) -> dict:
        plan = self._plan(s.plan_id)
        if failed := [c for c in plan.checks if not c["ok"]]:
            raise ToolError(f"{plan.id} fails {_n(len(failed), 'check')}, so it cannot go to a person: "
                            + "; ".join(f"{c['check']} ({c['detail']})" for c in failed) + ".")
        problems = self.text_problems([s.summary, *s.tradeoffs], s.procedures)
        summary, tradeoffs, written_by = s.summary, s.tradeoffs, "claude"
        if problems:
            self.refused_submissions += 1
            if self.refused_submissions < 3:
                raise ToolError("The plan is fine but its text is not. " + " ".join(problems))
            m = plan.metrics  # the plan passed every check, so it still goes to a person, with a summary written by code
            summary = (f"{_n(m['crews_used'], 'crew')} would patrol {_n(m['lines_planned'], 'line')} and cover {m['expected_customers_covered']:,} "
                       f"expected customer interruptions, {m['percent_of_expected_customers']}% of those on at-risk lines.")
            tradeoffs, written_by = [], "code"
        self.outcome = {"kind": "plan", "plan_id": plan.id, "summary": summary, "tradeoffs": tradeoffs, "written_by": written_by,
                        "procedures": [p for p in dict.fromkeys(s.procedures) if p in self.procedures]}
        return {"accepted": True, "plan_id": plan.id, "next": "A person now approves or rejects it. Nothing is dispatched."}

    def report_cannot_meet(self, s: CannotMeetInput) -> dict:
        r = self._need()
        available = r.crews - r.keep_in_reserve
        if available and any(p.ok for p in self.plans.values()):
            good = next(p.id for p in reversed(self.plans.values()) if p.ok)
            raise ToolError(f"{good} passes every check, so the goal can be met. Submit it.")
        if available and not self.plans:
            raise ToolError("Build at least one plan before saying that the goal cannot be met.")
        closest = self._plan(s.closest_plan_id) if s.closest_plan_id else None
        problems = self.text_problems([s.reason, *s.suggestions], [])
        if problems:
            self.refused_submissions += 1
            if self.refused_submissions < 3:
                raise ToolError(" ".join(problems))
        failed = [c for c in closest.checks if not c["ok"]] if closest else []
        by_code = ("No crews are available, so nothing can be patrolled." if not available else
                   "No plan passed every check. " + " ".join(f"{c['check']}: {c['detail']}." for c in failed))
        self.outcome = {"kind": "cannot_meet", "reason": by_code if problems else s.reason, "written_by": "code" if problems else "claude",
                        "plan_id": closest.id if closest else None, "suggestions": [] if problems else s.suggestions}
        return {"accepted": True}

    def _plan(self, plan_id: str) -> Plan:
        if plan_id not in self.plans:
            raise ToolError(f"There is no plan {plan_id}. " + (f"Plans so far: {', '.join(self.plans)}." if self.plans else "Call build_plan first."))
        return self.plans[plan_id]

    def text_problems(self, texts: list[str], procedures: list[str]) -> list[str]:
        text = "\n".join(texts)
        out = []
        if bad := invented_numbers(text, self._numbers):
            out.append(f"No tool returned {'these numbers' if len(bad) > 1 else 'this number'}: {', '.join(bad)}. Use numbers exactly as the tools gave them.")
        if bad := evals.entity_faithfulness(text)["hallucinated"]:
            out.append(f"These do not exist: {', '.join(bad)}.")
        if bad := sorted((set(evals.SOP_TAG.findall(text)) | set(procedures)) - set(self.procedures) - {"SOP-006"}):
            out.append(f"You did not look up {', '.join(bad)}.")
        if v := guardrails.check_output(text)["violations"]:
            out.append("Write it as a proposal, not an order: " + "; ".join(x["match"] for x in v) + ".")
        return out

    # ------------------------------------------------------------------ for the screen
    def view(self, plan: Plan) -> dict:
        """A plan with all of its lines, for the page and the approval record."""
        crews = []
        for row, (_, g) in zip(self.crew_rows(plan), plan.lines.groupby("crew")):
            crews.append({**row, "stops": [{"stop": int(r.stop), **_line(r)} for r in g.sort_values("stop").itertuples()]})
        return {"plan_id": plan.id, "ok": plan.ok, "checks": plan.checks, "metrics": plan.metrics, "crews": crews}

    def compare_with_ranked(self, plan: Plan) -> dict:
        """The patrol plan the app already has, given the same crews and put through the same checks."""
        r = self._need()
        crews = max(0, r.crews - r.keep_in_reserve)
        ranked = scoring.patrol_plan(crews, r.segments_per_crew, scoring.mode_name(self.storm_id), scores=self.scores)
        # The list has no visiting order inside a crew. Give it the best one, so it is not failed on a technicality.
        first = set(r.first_site_types)
        stops = sorted(ranked["segments"], key=lambda s: (s["critical_type"] not in first, s["rank"]))
        rows = pd.DataFrame([{"crew": int(s["crew_id"].split("-")[1]), "stop": i, "team": "Ranked list", "segment_id": s["segment_id"]}
                             for i, s in enumerate(stops, 1)], columns=["crew", "stop", "team", "segment_id"])
        lines = rows.merge(self.lines.reset_index(drop=True), on="segment_id", how="left")
        used = int(lines.crew.nunique())
        checks, m = self.check(lines, used), self.measure(lines)
        mine, theirs = sum(c["ok"] for c in plan.checks), sum(c["ok"] for c in checks)
        ours, base = plan.metrics["expected_customers_covered"], m["expected_customers_covered"]
        winner = "planner" if mine > theirs else "ranked" if theirs > mine else "planner" if ours > base else "ranked" if base > ours else "tie"
        return {"checks": checks, "metrics": m, "checks_passed": theirs, "planner_checks_passed": mine, "checks_total": len(checks),
                "customers_difference": ours - base, "winner": winner,
                "lines_in_common": int(plan.lines.segment_id.isin(lines.segment_id).sum())}


# ------------------------------------------------------------------ helpers
def _split(df: pd.DataFrame, crews: int, size: int, zone_limit: int | None, rank: str) -> list[list[str]]:
    """Share the best lines between crews. With a zone limit, each crew takes the zone that is worth most to it."""
    if not zone_limit:
        best = df.head(crews * size).sort_values(["zone", "feeder_id", rank], ascending=[True, True, False])
        ids = best.segment_id.tolist()
        return [ids[i * size:(i + 1) * size] for i in range(crews)]
    left = {z: list(zip(g.segment_id, g[rank])) for z, g in df.groupby("zone")}
    out: list[list[str]] = []
    for _ in range(crews):
        mine: list[str] = []
        for _ in range(zone_limit):
            room = size - len(mine)
            options = {z: sum(v for _, v in rows[:room]) for z, rows in left.items() if rows}
            if not room or not options:
                break
            z = max(sorted(options), key=options.__getitem__)
            mine += [s for s, _ in left[z][:room]]
            left[z] = left[z][room:]
        out.append(mine)
    return out


def _change(old: Plan, new: Plan) -> dict:
    a, b = set(old.lines.segment_id), set(new.lines.segment_id)
    was, now = {c["id"]: c for c in old.checks}, {c["id"]: c for c in new.checks}
    return {"lines_added": len(b - a), "lines_removed": len(a - b),
            "expected_customers": new.metrics["expected_customers_covered"] - old.metrics["expected_customers_covered"],
            "now_passes": [now[i]["check"] for i in now if now[i]["ok"] and not was[i]["ok"]],
            "now_fails": [now[i]["check"] for i in now if not now[i]["ok"] and was[i]["ok"]]}


def _line(r: Any) -> dict:
    return {"segment_id": r.segment_id, "feeder": r.feeder_id, "zone": r.zone, "probability": _pct(r.calibrated_prob),
            "customers": int(r.customers), "expected_customers_out": round(float(r.expected_customer_impact), 1),
            **({"serves": r.site} if isinstance(r.site, str) else {})}


def _pct(p: float) -> str:
    return f"{100 * p:.0f}%"


def _n(n: int, word: str) -> str:
    return f"{n:,} {word}{'' if n == 1 else 's'}"


def _list(items: list[str], last: str = "and") -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} {last} {items[-1]}" if items else ""


WORDS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
                                    "sixteen seventeen eighteen nineteen twenty".split())} | {"thirty": 30, "forty": 40, "fifty": 50, "sixty": 60}
_COUNT = r"\d{1,4}|" + "|".join(sorted(WORDS, key=len, reverse=True))
_IDS = re.compile(r"\b(?:SEG-\d+|SUB-\d+(?:-F\d+)?|SOP-\d+|Crew-\d+|v\d+|911|72[- ]?h(?:ours?)?)\b", re.I)
_NUMBER = re.compile(r"(?<![\w.])-?\d[\d,]*(?:\.\d+)?")


def crews_stated(goal: str) -> set[int]:
    """Crew totals the goal could mean: each number given for crews, and their sum ("3 crews north and 5 south")."""
    text = goal.lower()
    found = [WORDS.get(m, None) if m in WORDS else int(m) for m in
             re.findall(rf"\b({_COUNT})\b(?=(?:\s+[a-z-]+){{0,2}}\s+(?:crews?|teams?)\b)", text)]
    found += [WORDS[m] if m in WORDS else int(m) for m in re.findall(rf"\b(?:crews?|teams?)\s*(?::|=|is|are)\s*({_COUNT})\b", text)]
    if re.search(r"\b(?:no|without(?: any)?) (?:available )?crews?\b", text):
        found.append(0)
    return {n for n in (*found, sum(found)) if n is not None} if found else set()


def numbers_in(text: str) -> list[float]:
    return [float(m.replace(",", "")) for m in _NUMBER.findall(_IDS.sub(" ", text))]


def invented_numbers(text: str, known: list[float]) -> list[str]:
    """Numbers in the text that no tool returned. A rounded form of a known number is fine (4,812 as 4,800 or 4.8)."""
    pool = np.abs(np.array(known or [np.inf]))
    bad = []
    for raw in _NUMBER.findall(_IDS.sub(" ", text)):
        token = raw.lstrip("-").replace(",", "").rstrip(".")
        v = abs(float(token))
        zeros = len(token) - len(token.rstrip("0")) if "." not in token else 0
        step = 10.0 ** -len(token.split(".")[1]) if "." in token else 10.0 ** min(zeros, 2) if v >= 1000 else 1.0
        if not np.any(np.abs(pool - v) <= step / 2 + 1e-9):
            bad.append(raw)
    return list(dict.fromkeys(bad))


TOOLS: list[Tool] = [
    Tool("set_requirements", "Write down the goal", "Record the goal as facts that code can check. Call this before build_plan. Include every limit the goal states and nothing it does not. Locked once a plan exists.",
         Requirements, Toolbox.set_requirements),
    Tool("get_forecast", "Read the forecast", "Peak wind gust, rain and lightning for each of the 8 zones.", NoInput, Toolbox.get_forecast),
    Tool("get_risk_summary", "Compare areas", "At-risk power lines and expected customers out, added up by zone or by feeder. Use it to see where the damage is likely.",
         RiskInput, Toolbox.get_risk_summary),
    Tool("find_segments", "Find power lines", "Search individual lines by zone, feeder, site type or probability.", FindInput, Toolbox.find_segments),
    Tool("list_critical_sites", "Look up critical sites", "Hospitals, life-support customers, 911 centres, water plants and shelters, with the lines that serve them and how likely each is to fail.",
         SitesInput, Toolbox.list_critical_sites),
    Tool("explain_segment", "Ask why a line is at risk", "The model's main reasons for one line's probability.", ExplainInput, Toolbox.explain_segment),
    Tool("search_procedures", "Search procedures", "Find company procedures (SOPs) on a topic. Look a procedure up before you cite it.", SearchInput, Toolbox.search_procedures),
    Tool("build_plan", "Build a plan", "Assign crews to at-risk lines and check the result against the requirements. You decide the strategy: how many teams, what each is for and how lines are ranked. "
         "Returns every check, the totals and what changed since the last plan. Call it again with another strategy to fix a failed check or to compare.", BuildInput, Toolbox.build_plan),
    Tool("submit_plan", "Hand over the plan", "Finish: send a plan that passed every check to a person for approval.", SubmitInput, Toolbox.submit_plan, True),
    Tool("report_cannot_meet", "Say it can't be done", "Finish: say that no plan can meet the goal, and why. Only when there are no crews or the plans you built failed a check that cannot be fixed.",
         CannotMeetInput, Toolbox.report_cannot_meet, True),
]
BY_NAME = {t.name: t for t in TOOLS}
