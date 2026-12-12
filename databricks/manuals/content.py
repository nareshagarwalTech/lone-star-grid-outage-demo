"""Fictional equipment manuals for the crew troubleshooting assistant.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

The manufacturer "Mesquite Ridge Apparatus Co." and every model, value and procedure below are invented for
the Lone Star Grid demo. They read like real O&M manuals (tables, fault codes, diagrams) so that document
parsing, chunking and retrieval have realistic material to work on. They are not real equipment guidance.

Layout: MANUALS is a list of manuals; each manual has numbered sections ("4.1") and each section has blocks:
  ("p", text) · ("bullets", [text, ...]) · ("table", {"caption", "header", "rows"}) · ("figure", {"kind", "caption"})
build_pdfs.py renders them to PDF. Section ids used by the retrieval eval are "<model> <number>", e.g. "MRA-R27 4.1".
"""
from __future__ import annotations

MANUFACTURER = "Mesquite Ridge Apparatus Co. (fictional)"
DISCLAIMER = ("Fictional manual for the Lone Star Grid demo. Synthetic content: not real equipment guidance. "
              "Always follow your utility's safety rules, switching orders and lockout/tagout procedures.")

MANUALS: list[dict] = [
    # ------------------------------------------------------------------ recloser
    {
        "manual_id": "MRA-R27-OM", "model": "MRA-R27", "equipment_class": "RECLOSER",
        "title": "MRA-R27 Three-Phase Electronic Recloser with MRC-4 Control",
        "subtitle": "Installation, Operation and Maintenance Manual", "revision": "Rev C - 2024",
        "sections": [
            {"num": "1", "title": "Safety and qualified personnel", "blocks": [
                ("p", "The MRA-R27 is a pole-mounted, three-phase vacuum recloser rated for 27 kV class distribution "
                      "systems. The MRC-4 control can trip or close the recloser at any time, locally or from SCADA. "
                      "Only qualified line workers may work on the recloser, its control cabinet or its control cable."),
                ("bullets", [
                    "Before any work on the control or the control cable, place the control in NON-RECLOSE and apply "
                    "HOT LINE TAG from the front panel. HOT LINE TAG blocks all close commands, local and remote.",
                    "Opening, closing or bypassing the recloser is a switching operation. It requires an authorized "
                    "switching order from the System Operator. Do not operate the recloser on your own authority.",
                    "Never defeat or jumper the HOT LINE TAG input or the manual trip handle interlock.",
                    "The 24 VDC battery can deliver high short-circuit current. Remove rings and use insulated tools.",
                    "Treat the recloser as energized from both source and load side until tested and grounded.",
                ]),
            ]},
            {"num": "2", "title": "Ratings and specifications", "blocks": [
                ("p", "Nameplate ratings for the standard MRA-R27 configuration are listed below. Ratings for the "
                      "MRA-R27H high-interrupting variant are shown in brackets."),
                ("table", {"caption": "Table 2-1. MRA-R27 ratings",
                           "header": ["Parameter", "Rating"],
                           "rows": [["Maximum design voltage", "27 kV"], ["Basic insulation level (BIL)", "125 kV"],
                                    ["Continuous current", "630 A [800 A]"],
                                    ["Symmetrical interrupting current", "12.5 kA [16 kA]"],
                                    ["Mechanical operations", "10,000"],
                                    ["Interrupting medium", "Vacuum, solid-dielectric encapsulated"],
                                    ["Control power", "120 VAC from auxiliary transformer"],
                                    ["Control battery", "24 VDC, 7 Ah sealed lead-acid"],
                                    ["Operating temperature", "-40 C to +55 C"],
                                    ["Weight (tank and mechanism)", "152 kg"]]}),
            ]},
            {"num": "3", "title": "MRC-4 control panel and indicators", "blocks": [
                ("p", "The MRC-4 front panel shows recloser state, alarms and the active protection group. "
                      "Indicator meanings are listed in Table 3-1. The panel layout is shown in Figure 3-1."),
                ("figure", {"kind": "r27_panel", "caption": "Figure 3-1. MRC-4 control front panel layout"}),
                ("table", {"caption": "Table 3-1. Front panel indicators",
                           "header": ["Indicator", "Color", "Meaning"],
                           "rows": [["CONTROL OK", "Green", "Self-test passed, control healthy"],
                                    ["AC POWER", "Green", "120 VAC control power present"],
                                    ["BATTERY ALARM", "Amber", "Battery below 22.8 VDC or failed load test"],
                                    ["RECLOSER CLOSED", "Red", "Main contacts closed"],
                                    ["RECLOSER OPEN", "Green", "Main contacts open"],
                                    ["LOCKOUT", "Red", "Reclose sequence ended open; manual reset needed"],
                                    ["HOT LINE TAG", "Amber", "Close blocked; one-shot to lockout active"],
                                    ["COMM", "Green flashing", "SCADA radio link active"]]}),
            ]},
            {"num": "4.1", "title": "Fault and alarm codes", "blocks": [
                ("p", "The MRC-4 records an event code for every alarm. Read the code from the display under "
                      "MENU > EVENTS or from the SCADA event log. Codes, likely causes and first actions:"),
                ("table", {"caption": "Table 4-1. MRC-4 event and alarm codes",
                           "header": ["Code", "Meaning", "Likely cause", "First action"],
                           "rows": [
                               ["E-11", "Battery voltage low", "Battery past life, charger fuse F2 open",
                                "Check F2, then load-test battery (Section 4.4)"],
                               ["E-14", "AC control power lost", "Auxiliary transformer fuse or supply outage",
                                "Check aux transformer fuse; control runs on battery about 24 h"],
                               ["E-21", "Trip coil circuit open", "Loose control cable pin, failed trip coil",
                                "Check control cable pins 3 and 4; measure coil 9-12 ohm"],
                               ["E-23", "Close solenoid failure", "Low battery during close, solenoid wear",
                                "Clear E-11 first; measure solenoid 4-6 ohm"],
                               ["E-31", "Contact wear above 80 percent", "High fault duty",
                                "Plan interrupter replacement within 12 months"],
                               ["E-36", "Vacuum integrity suspect", "Loss of vacuum in one interrupter",
                                "Remove from service via switching order; test (Section 6)"],
                               ["E-42", "Phase current imbalance", "CT wiring fault or open phase upstream",
                                "Compare phase currents with SCADA; check CT shorting block"],
                               ["E-47", "SCADA communications lost", "Radio, antenna cable or RTU fault",
                                "Check antenna connector and radio power; notify System Operator"],
                               ["E-52", "Cabinet temperature high", "Heater thermostat stuck on, blocked vents",
                                "Check heater thermostat (set 10 C) and vent screens"],
                               ["E-58", "Sequence lockout", "Permanent fault beyond the recloser",
                                "Do not reset; patrol line and follow Section 4.2"]]}),
            ]},
            {"num": "4.2", "title": "Recloser locked out after a fault", "blocks": [
                ("p", "A LOCKOUT indication with event E-58 means the fault persisted through the full reclose "
                      "sequence (default: one fast and three delayed shots). The fault is most likely permanent: a "
                      "tree on the line, a failed insulator, a broken conductor or a failed downstream device."),
                ("bullets", [
                    "Report the lockout and the fault targets (phase and ground pickup, fault current) to the System "
                    "Operator. The event log stores the last 1,000 events with fault current per phase.",
                    "Patrol the protected zone downstream of the recloser. Fault current above 4 kA usually means "
                    "the fault is in the first third of the zone.",
                    "Do not reset or close the recloser until the cause is found and cleared and the System Operator "
                    "issues the switching order. Repeated closing into a permanent fault wears the interrupters "
                    "(see E-31) and is a safety hazard.",
                    "Record the cause and the fault current on the work order so contact wear can be tracked.",
                ]),
            ]},
            {"num": "4.3", "title": "Nuisance tripping and cold load pickup", "blocks": [
                ("p", "Trips with no fault found on patrol are usually caused by settings that no longer match the "
                      "load, by inrush after a long outage (cold load pickup) or by a CT wiring problem."),
                ("bullets", [
                    "Compare the peak phase current in the event log with the minimum trip setting. Minimum trip "
                    "should be at least 2 times the peak load current.",
                    "After outages longer than 30 minutes, the cold load pickup function raises minimum trip to "
                    "2 times setting for 10 seconds. Confirm the function is enabled in protection group A.",
                    "Event E-42 together with ground trips points to a CT wiring fault; check the CT shorting block "
                    "for loose screws.",
                    "Setting changes are made only by protection engineering. Field crews report the findings.",
                ]),
            ]},
            {"num": "4.4", "title": "Battery and charger troubleshooting", "blocks": [
                ("p", "Most E-11 and E-23 events are caused by an aged battery. The MRC-4 runs an automatic battery "
                      "load test every 24 hours. Use the values below for the manual test."),
                ("table", {"caption": "Table 4-2. Battery and charger test values",
                           "header": ["Test", "Acceptable", "Action if outside"],
                           "rows": [["Float voltage (charger on)", "27.2 V +/- 0.3 V", "Check charger and fuse F2"],
                                    ["Open-circuit voltage (charger off, 1 h)", "25.0 V or higher",
                                     "Replace battery"],
                                    ["Load test: 5 A for 30 s", "Stays above 23.5 V", "Replace battery"],
                                    ["Battery age", "Under 4 years", "Replace at 4 years regardless"],
                                    ["Charger fuse F2", "Continuity", "Replace with 2 A slow-blow only"]]}),
                ("p", "Replace both 12 V blocks together and record the install date on the battery label and the "
                      "work order. A battery that fails within 12 months usually means the cabinet heater is stuck "
                      "on (see E-52)."),
            ]},
            {"num": "5", "title": "Maintenance intervals", "blocks": [
                ("table", {"caption": "Table 5-1. Recommended maintenance intervals",
                           "header": ["Task", "Interval"],
                           "rows": [["Visual inspection from ground (bushings, tank, control cabinet)", "Annually"],
                                    ["Download event log and contact wear", "Annually"],
                                    ["Battery replacement", "Every 4 years"],
                                    ["Operational test (trip and close via switching order)", "Every 3 years"],
                                    ["Contact resistance and insulation tests", "Every 6 years or after E-36"],
                                    ["Interrupter replacement", "At 100 percent wear or 10,000 operations"]]}),
            ]},
            {"num": "6", "title": "Test procedures and acceptance values", "blocks": [
                ("p", "Tests are made with the recloser isolated, grounded and removed from service under a switching "
                      "order. Record results on the work order."),
                ("table", {"caption": "Table 6-1. Electrical test acceptance values",
                           "header": ["Test", "Good", "Monitor", "Replace"],
                           "rows": [["Contact resistance per phase (100 A DC)", "Below 100 micro-ohm",
                                     "100-150 micro-ohm", "Above 150 micro-ohm"],
                                    ["Insulation resistance, 2.5 kV, phase to ground", "Above 5,000 megohm",
                                     "1,000-5,000 megohm", "Below 1,000 megohm"],
                                    ["Vacuum integrity, 40 kV AC for 60 s, contacts open", "No breakdown", "-",
                                     "Any breakdown"]]}),
            ]},
            {"num": "7", "title": "Torque values", "blocks": [
                ("table", {"caption": "Table 7-1. Torque values",
                           "header": ["Connection", "Torque"],
                           "rows": [["Terminal pads (line and load)", "40 ft-lb"], ["Tank ground connector", "30 ft-lb"],
                                    ["Pole mounting bracket bolts", "60 ft-lb"], ["Control cable gland nut", "8 ft-lb"]]}),
            ]},
        ],
    },
    # ------------------------------------------------------------------ pole-top transformer
    {
        "manual_id": "MRA-PT50-OM", "model": "MRA-PT50", "equipment_class": "TRANSFORMER_OH",
        "title": "MRA-PT50 Single-Phase Pole-Top Distribution Transformer, 25-100 kVA",
        "subtitle": "Installation, Operation and Maintenance Manual", "revision": "Rev B - 2023",
        "sections": [
            {"num": "1", "title": "Safety", "blocks": [
                ("bullets", [
                    "Treat the transformer as energized from the primary and the secondary. Customer generators can "
                    "backfeed the secondary and energize the primary at full voltage.",
                    "Open the primary fuse cutout and ground the primary before work. Opening the cutout is done "
                    "with a load-break tool under the crew's switching authority.",
                    "A bulged tank, a tank that is hot to the touch or oil spraying from the pressure relief valve "
                    "means an internal fault. Do not re-energize. Keep clear and report.",
                    "All MRA-PT50 units are non-PCB (below 1 ppm), marked with a blue non-PCB label.",
                ]),
            ]},
            {"num": "2", "title": "Ratings", "blocks": [
                ("table", {"caption": "Table 2-1. MRA-PT50 ratings by size",
                           "header": ["kVA", "Primary", "Secondary", "Impedance", "Oil volume", "Weight"],
                           "rows": [["25", "7,200 V", "120/240 V", "1.9 %", "38 L", "190 kg"],
                                    ["50", "7,200 V", "120/240 V", "2.1 %", "57 L", "290 kg"],
                                    ["100", "7,200 V", "120/240 V", "2.4 %", "95 L", "480 kg"]]}),
                ("p", "All sizes: BIL 95 kV, mineral oil, additive polarity, 65 C average winding rise."),
            ]},
            {"num": "3", "title": "Connections, polarity and taps", "blocks": [
                ("p", "The primary connects to bushing H1. H2 is bonded to the tank and the system neutral. The "
                      "secondary terminals are X1 (120 V), X2 (neutral) and X3 (120 V); X1 to X3 is 240 V. Figure 3-1 "
                      "shows the connections. The de-energized tap changer has five positions."),
                ("figure", {"kind": "pt50_wiring", "caption": "Figure 3-1. MRA-PT50 connection diagram"}),
                ("table", {"caption": "Table 3-1. Tap changer positions",
                           "header": ["Tap", "Primary voltage", "Secondary at 7,200 V supply"],
                           "rows": [["A", "7,560 V (+5 %)", "114/228 V"], ["B", "7,380 V (+2.5 %)", "117/234 V"],
                                    ["C (nominal)", "7,200 V", "120/240 V"], ["D", "7,020 V (-2.5 %)", "123/246 V"],
                                    ["E", "6,840 V (-5 %)", "126/252 V"]]}),
                ("p", "Change taps only with the transformer de-energized. Moving one position changes secondary "
                      "voltage by about 3 V on the 120 V leg."),
            ]},
            {"num": "4.1", "title": "Symptoms and likely causes", "blocks": [
                ("table", {"caption": "Table 4-1. Troubleshooting guide",
                           "header": ["Symptom", "Likely cause", "Check or action"],
                           "rows": [
                               ["Low voltage at all customers", "Tap position too high, overload",
                                "Check tap (Table 3-1) and AMI peak load"],
                               ["Voltage swings, lights brighten and dim", "Loose or open secondary neutral",
                                "Check X2 connection and neutral splices; urgent"],
                               ["Flicker on one service", "Loose service connector", "Tighten X1/X3 connector"],
                               ["Loud humming", "Sustained overload, loose core clamp", "Compare load to nameplate"],
                               ["Oil weeping at gasket", "Gasket aging", "Clean, mark, re-inspect in 90 days"],
                               ["Active oil drip", "Failed gasket or cracked bushing", "Schedule replacement"],
                               ["Bulged or hot tank", "Internal fault", "Do not re-energize; replace"],
                               ["Primary fuse blows repeatedly", "Secondary fault, overload, internal fault",
                                "Follow Section 4.2"]]}),
            ]},
            {"num": "4.2", "title": "Blown primary fuse", "blocks": [
                ("p", "A blown fuse in the primary cutout has three common causes: a fault on the secondary or a "
                      "service, a sustained overload, or an internal transformer fault. Find which before re-fusing."),
                ("bullets", [
                    "Inspect secondaries and services for contact with trees or damage.",
                    "With the cutout open and the primary grounded, measure secondary insulation resistance (500 V): "
                    "above 100 megohm is acceptable.",
                    "Run a turns-ratio test (Section 6). A ratio outside +/- 0.5 percent of nameplate means an internal "
                    "winding fault: replace the unit.",
                    "If the fuse blows a second time within 24 hours of re-fusing, treat it as an internal fault and "
                    "replace the transformer. Do not install a larger fuse.",
                ]),
                ("table", {"caption": "Table 4-2. Primary fuse link sizes at 7,200 V",
                           "header": ["kVA", "Full-load primary current", "Fuse link"],
                           "rows": [["25", "3.5 A", "5T"], ["50", "6.9 A", "10T"], ["100", "13.9 A", "15T"]]}),
            ]},
            {"num": "4.3", "title": "Overload guidance", "blocks": [
                ("p", "Pole-top units have no oil temperature gauge. Use AMI interval data for the customers on the "
                      "transformer to estimate peak load. Short peaks are acceptable; sustained overload ages the "
                      "insulation quickly."),
                ("bullets", [
                    "Peak load above 140 percent of nameplate for more than 2 hours on more than 5 days a year: "
                    "schedule an upsize.",
                    "Peak load above 180 percent at any time: upsize within 30 days.",
                    "Repeated fuse operations on hot afternoons usually mean overload, not a fault.",
                ]),
            ]},
            {"num": "5", "title": "Inspection and maintenance", "blocks": [
                ("table", {"caption": "Table 5-1. Inspection items",
                           "header": ["Item", "Interval", "Reject criteria"],
                           "rows": [["Tank and gaskets", "With pole inspection (10 years) or patrol",
                                     "Active leak, rust-through, bulging"],
                                    ["Bushings", "Same", "Cracks, flashover marks"],
                                    ["Lightning arrester", "Same", "Disconnector operated, cracked housing"],
                                    ["Grounding", "Same", "Ground resistance above 25 ohm"]]}),
            ]},
            {"num": "6", "title": "Tests", "blocks": [
                ("table", {"caption": "Table 6-1. Acceptance values",
                           "header": ["Test", "Acceptable"],
                           "rows": [["Turns ratio (TTR)", "Within +/- 0.5 % of nameplate"],
                                    ["Insulation resistance HV to ground, 5 kV", "Above 1,000 megohm"],
                                    ["Insulation resistance LV to ground, 500 V", "Above 100 megohm"],
                                    ["Oil dielectric breakdown", "Above 30 kV"]]}),
            ]},
            {"num": "7", "title": "Oil leaks and spills", "blocks": [
                ("p", "Clean small weeps and mark the spot to check growth at the next visit. For an active drip, "
                      "place absorbent pads, schedule replacement and record the leak on the work order. Report any "
                      "spill above 1 gallon (3.8 L) to the environmental desk the same day."),
            ]},
        ],
    },
    # ------------------------------------------------------------------ pad-mount transformer
    {
        "manual_id": "MRA-PM75-OM", "model": "MRA-PM75", "equipment_class": "TRANSFORMER_UG",
        "title": "MRA-PM75 Three-Phase Pad-Mounted Transformer, 75-500 kVA",
        "subtitle": "Installation, Operation and Maintenance Manual", "revision": "Rev D - 2024",
        "sections": [
            {"num": "1", "title": "Safety", "blocks": [
                ("bullets", [
                    "The cabinet is secured with a penta-head bolt and a padlock. Keep it locked whenever unattended.",
                    "The primary compartment is dead-front with 200 A load-break elbows. Operate elbows only with a "
                    "hot stick and only if the elbow is load-break rated. Never operate a dead-break elbow under load.",
                    "The transformer may be fed from either side of the loop. Test both primary bushings before "
                    "grounding.",
                    "Water in the cabinet, tracking marks or a burnt smell mean a possible flashover. Do not open the "
                    "primary compartment while energized; report it.",
                ]),
            ]},
            {"num": "2", "title": "Ratings", "blocks": [
                ("table", {"caption": "Table 2-1. MRA-PM75 ratings",
                           "header": ["Parameter", "Rating"],
                           "rows": [["Sizes", "75, 150, 300, 500 kVA"], ["Primary", "12,470 GrdY/7,200 V, loop feed"],
                                    ["Secondary", "208Y/120 V or 480Y/277 V"], ["BIL", "95 kV"],
                                    ["Primary bushings", "200 A load-break wells (H1A/H1B, H2A/H2B, H3A/H3B)"],
                                    ["Overcurrent protection", "Bay-O-Net expulsion fuse in series with current-limiting fuse"],
                                    ["Liquid", "Natural ester fluid, fire point above 300 C"]]}),
            ]},
            {"num": "3", "title": "Cabinet layout", "blocks": [
                ("p", "Figure 3-1 shows the cabinet. The primary compartment (left) holds the loop-feed bushings, the "
                      "Bay-O-Net fuses, the parking stands and the liquid level gauge. The secondary compartment "
                      "(right) holds the X terminals and the secondary neutral."),
                ("figure", {"kind": "pm75_cabinet", "caption": "Figure 3-1. MRA-PM75 cabinet layout (doors open)"}),
            ]},
            {"num": "4.1", "title": "Troubleshooting", "blocks": [
                ("table", {"caption": "Table 4-1. Pad-mount troubleshooting",
                           "header": ["Symptom", "Likely cause", "Action"],
                           "rows": [
                               ["Elbow tracking or flashover marks", "Moisture, poor elbow seating, missing grease",
                                "Replace elbow and insert; clean and re-grease bushing"],
                               ["Water standing in cabinet", "Blocked sill, low pad after settling",
                                "Pump out, regrade pad, check elbows for tracking"],
                               ["One phase out at customers", "Bay-O-Net fuse operated", "Follow Section 4.2"],
                               ["Liquid level below mark", "Leak at drain valve or gasket", "Find leak, top up with "
                                                                                          "natural ester only"],
                               ["Hot spot on infrared scan", "Loose secondary connection",
                                "Rate by Table 4-2 and tighten or replace connector"],
                               ["Cabinet corrosion", "Fertilizer, irrigation, coastal air", "Coat or replace cabinet"]]}),
            ]},
            {"num": "4.2", "title": "Bay-O-Net fuse operations", "blocks": [
                ("p", "An operated Bay-O-Net fuse usually means a secondary fault or overload. An operated "
                      "current-limiting fuse means an internal transformer fault: replace the transformer."),
                ("bullets", [
                    "Vent the fuse holder before removal to release tank pressure. Use a hot stick.",
                    "Inspect the expulsion fuse link. If only the Bay-O-Net link operated, check the secondary before "
                    "re-fusing.",
                    "If the current-limiting fuse has operated, do not re-fuse. Replace the transformer.",
                    "Wipe the fuse holder and re-seat fully; a partially seated holder leaks fluid.",
                ]),
            ]},
            {"num": "4.3", "title": "Infrared thermography thresholds", "blocks": [
                ("table", {"caption": "Table 4-2. Temperature rise above a similar component",
                           "header": ["Delta-T", "Priority", "Action"],
                           "rows": [["1-10 C", "Low", "Recheck at next scan"],
                                    ["11-20 C", "Medium", "Repair within 90 days"],
                                    ["21-40 C", "High", "Repair within 14 days"],
                                    ["Above 40 C", "Critical", "Repair now; reduce load if possible"]]}),
            ]},
            {"num": "5", "title": "Maintenance", "blocks": [
                ("table", {"caption": "Table 5-1. Maintenance intervals",
                           "header": ["Task", "Interval"],
                           "rows": [["External inspection (pad, cabinet, locks, labels)", "Every 2 years"],
                                    ["Infrared scan of secondary", "Every 2 years and after overload alarms"],
                                    ["Liquid level and sample", "Every 5 years"],
                                    ["Elbow and insert inspection", "When the primary is de-energized"]]}),
            ]},
            {"num": "6", "title": "Torque values", "blocks": [
                ("table", {"caption": "Table 6-1. Torque values",
                           "header": ["Connection", "Torque"],
                           "rows": [["Secondary spade terminals", "55 ft-lb"], ["Ground pad connectors", "40 ft-lb"],
                                    ["Penta-head cabinet bolt", "Hand-tight plus 1/4 turn"],
                                    ["Bushing well studs", "10 ft-lb"]]}),
            ]},
        ],
    },
    # ------------------------------------------------------------------ capacitor bank controller
    {
        "manual_id": "MRA-CBC12-OM", "model": "MRA-CBC12", "equipment_class": "CAPACITOR_BANK",
        "title": "MRA-CBC12 Switched Capacitor Bank Controller",
        "subtitle": "Operation and Troubleshooting Manual", "revision": "Rev A - 2025",
        "sections": [
            {"num": "1", "title": "Safety", "blocks": [
                ("bullets", [
                    "Capacitors store energy after they are disconnected. Wait at least 5 minutes after opening the "
                    "bank, then short and ground every capacitor terminal before touching it.",
                    "Place the controller in MANUAL-LOCAL before working at the bank so it cannot switch.",
                    "Switching the bank in or out for service is done under the System Operator's switching order.",
                ]),
            ]},
            {"num": "2", "title": "Specifications", "blocks": [
                ("table", {"caption": "Table 2-1. MRA-CBC12 specifications",
                           "header": ["Parameter", "Value"],
                           "rows": [["Bank sizes supported", "600 and 1,200 kvar, three-phase"],
                                    ["Switches", "Oil or vacuum, 15 kV class"],
                                    ["Voltage sensing", "120 VAC from control power transformer"],
                                    ["Neutral current sensor", "Window CT, 0-20 A"],
                                    ["Daily operation limit (default)", "8 operations per day"],
                                    ["Communications", "DNP3 over radio"]]}),
            ]},
            {"num": "3", "title": "Control modes", "blocks": [
                ("p", "The controller switches the bank to support voltage and reduce reactive power flow. Figure 3-1 "
                      "shows the control block diagram."),
                ("figure", {"kind": "cbc12_block", "caption": "Figure 3-1. MRA-CBC12 control block diagram"}),
                ("table", {"caption": "Table 3-1. Control modes",
                           "header": ["Mode", "Close bank when", "Open bank when"],
                           "rows": [["Voltage", "Voltage below 118 V for 60 s", "Voltage above 126 V for 60 s"],
                                    ["VAR", "Lagging kvar above 75 % of bank size", "Leading kvar above 25 %"],
                                    ["Time", "Weekdays 07:00", "Weekdays 21:00"],
                                    ["Temperature", "Ambient above 32 C", "Ambient below 27 C"]]}),
            ]},
            {"num": "4.1", "title": "Alarm codes", "blocks": [
                ("table", {"caption": "Table 4-1. CBC12 alarm codes",
                           "header": ["Code", "Meaning", "Likely cause", "Action"],
                           "rows": [
                               ["C-02", "Neutral current unbalance", "Blown capacitor fuse, failed capacitor unit",
                                "Inspect fuses; follow Section 4.2"],
                               ["C-05", "Blown fuse detected", "Capacitor unit failure or lightning",
                                "Open bank by switching order; replace fuse and test unit"],
                               ["C-07", "Switch failed to operate", "Switch mechanism, low control voltage",
                                "Check control voltage; inspect switch"],
                               ["C-09", "Voltage sensor fault", "Control power transformer fuse open",
                                "Check CPT fuse; verify 120 VAC"],
                               ["C-12", "Daily operation limit reached", "Hunting between voltage limits",
                                "Report to engineering; bandwidth may be too narrow"]]}),
            ]},
            {"num": "4.2", "title": "Blown capacitor fuses and neutral unbalance", "blocks": [
                ("p", "A neutral current above 4 A on a 600 kvar bank (8 A on 1,200 kvar) with alarm C-02 means one "
                      "phase is out, usually from a blown fuse. Running a bank with one phase out overstresses the "
                      "other units."),
                ("bullets", [
                    "Open the bank by switching order and wait 5 minutes.",
                    "Short and ground all terminals, then test each capacitor unit with a capacitance meter: replace "
                    "any unit more than 5 percent from nameplate microfarads.",
                    "Replace fuses on all three phases if one has blown twice in 12 months.",
                ]),
            ]},
            {"num": "5", "title": "Maintenance", "blocks": [
                ("table", {"caption": "Table 5-1. Maintenance intervals",
                           "header": ["Task", "Interval"],
                           "rows": [["Seasonal check before summer peak (fuses, switch operation)", "Annually, April"],
                                    ["Controller log download and settings review", "Annually"],
                                    ["Capacitor unit capacitance test", "Every 5 years"]]}),
            ]},
        ],
    },
    # ------------------------------------------------------------------ load-break switch
    {
        "manual_id": "MRA-SW9-OM", "model": "MRA-SW9", "equipment_class": "SWITCH",
        "title": "MRA-SW9 Gang-Operated Overhead Load-Break Switch",
        "subtitle": "Operation and Maintenance Manual", "revision": "Rev B - 2022",
        "sections": [
            {"num": "1", "title": "Safety and switching authority", "blocks": [
                ("bullets", [
                    "Operating the switch is a switching operation and requires a switching order from the System "
                    "Operator.",
                    "Stand on the grounding mat and wear rubber gloves when operating the handle.",
                    "Lock the handle in the operated position and apply the tag named on the switching order.",
                ]),
            ]},
            {"num": "2", "title": "Ratings", "blocks": [
                ("table", {"caption": "Table 2-1. MRA-SW9 ratings",
                           "header": ["Parameter", "Rating"],
                           "rows": [["Voltage class", "15 kV and 27 kV"], ["Continuous current", "600 A or 900 A"],
                                    ["Load-break current", "600 A with arcing horns"],
                                    ["Momentary current", "40 kA"], ["Mechanical operations", "2,000"]]}),
            ]},
            {"num": "3", "title": "Troubleshooting", "blocks": [
                ("table", {"caption": "Table 3-1. Switch troubleshooting",
                           "header": ["Symptom", "Likely cause", "Action"],
                           "rows": [["Handle hard to operate", "Ice, corrosion, misaligned interphase rod",
                                     "Lubricate pivots; realign rod; do not force"],
                                    ["One blade does not fully close", "Misalignment, bent blade",
                                     "Adjust stop bolt; replace blade if bent"],
                                    ["Hot spot on infrared scan", "Contact pressure low, pitted contacts",
                                     "Rate by delta-T; clean or replace contacts"],
                                    ["Arcing horns burnt", "Load breaks above rating",
                                     "Replace horns; review switching practice"]]}),
            ]},
            {"num": "4", "title": "Maintenance and lubrication", "blocks": [
                ("p", "Inspect from the ground every 2 years. Every 6 years, or after 300 operations, de-energize under "
                      "a switching order, clean and inspect contacts, lubricate pivots with the approved contact "
                      "grease and check that all three blades close within 6 mm of each other."),
            ]},
        ],
    },
]


def section_ids() -> list[str]:
    """All '<model> <num>' section ids, in document order (used by the eval set and tests)."""
    return [f"{m['model']} {s['num']}" for m in MANUALS for s in m["sections"]]
