"""Makes web/public/models/cross-encoder/model.onnx: the reranker that reads a question and a passage together.

    pip install onnx onnxruntime safetensors      # not needed by the API itself
    cd api && python -m inside.build_cross_encoder <path to model.safetensors>

The input is the published weight file of cross-encoder/ms-marco-MiniLM-L6-v2. The network is written out here with ONNX
operators, because the usual export needs PyTorch, which this project rules out. The weights are then stored as 8-bit
whole numbers, which takes the file from 90 MB to 23 MB so that a browser can download it.
"""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parents[2] / "web" / "public" / "models" / "cross-encoder" / "model.onnx"
LAYERS, HEADS, SIZE = 6, 12, 384
INPUTS = ("input_ids", "token_type_ids")


def build(weights: dict[str, np.ndarray]):
    """The BERT network with one number at the end: how well the passage answers the question."""
    from onnx import TensorProto, helper, numpy_helper

    nodes, stored = [], {}

    def const(name: str, value: np.ndarray) -> str:
        stored.setdefault(name, numpy_helper.from_array(value, name))
        return name

    def weight(name: str, turned: bool = False) -> str:
        w = weights[name]
        return const(name, np.ascontiguousarray(w.T) if turned else w)

    def op(kind: str, *inputs: str, **settings) -> str:
        out = f"{kind}_{len(nodes)}"
        nodes.append(helper.make_node(kind, list(inputs), [out], name=out, **settings))
        return out

    def dense(x: str, name: str) -> str:
        return op("Add", op("MatMul", x, weight(f"{name}.weight", turned=True)), weight(f"{name}.bias"))

    def norm(x: str, name: str) -> str:
        return op("LayerNormalization", x, weight(f"{name}.weight"), weight(f"{name}.bias"), axis=-1, epsilon=1e-12)

    def ints(name: str, *values: int) -> str:
        return const(name, np.array(values, dtype=np.int64))

    words = op("Gather", weight("bert.embeddings.word_embeddings.weight"), "input_ids")
    parts = op("Gather", weight("bert.embeddings.token_type_embeddings.weight"), "token_type_ids")
    length = op("Shape", "input_ids", start=1, end=2)
    places = op("Slice", weight("bert.embeddings.position_embeddings.weight"), ints("zero", 0), length, ints("zero", 0))
    x = norm(op("Add", op("Add", words, parts), places), "bert.embeddings.LayerNorm")

    split, joined = ints("split", 0, -1, HEADS, SIZE // HEADS), ints("joined", 0, -1, SIZE)
    scale = const("scale", np.array(np.sqrt(SIZE // HEADS), dtype=np.float32))
    for n in range(LAYERS):
        at = f"bert.encoder.layer.{n}"
        q, k, v = (op("Transpose", op("Reshape", dense(x, f"{at}.attention.self.{part}"), split), perm=[0, 2, 1, 3])
                   for part in ("query", "key", "value"))
        share = op("Softmax", op("Div", op("MatMul", q, op("Transpose", k, perm=[0, 1, 3, 2])), scale), axis=-1)
        read = op("Reshape", op("Transpose", op("MatMul", share, v), perm=[0, 2, 1, 3]), joined)
        x = norm(op("Add", x, dense(read, f"{at}.attention.output.dense")), f"{at}.attention.output.LayerNorm")
        wide = op("Gelu", dense(x, f"{at}.intermediate.dense"))
        x = norm(op("Add", x, dense(wide, f"{at}.output.dense")), f"{at}.output.LayerNorm")

    first = op("Gather", x, const("first", np.array(0, dtype=np.int64)), axis=1)
    score = dense(op("Tanh", dense(first, "bert.pooler.dense")), "classifier")
    nodes.append(helper.make_node("Identity", [score], ["score"]))
    graph = helper.make_graph(
        nodes, "cross-encoder", [helper.make_tensor_value_info(i, TensorProto.INT64, [1, "tokens"]) for i in INPUTS],
        [helper.make_tensor_value_info("score", TensorProto.FLOAT, [1, 1])], list(stored.values()))
    return helper.make_model(graph, opset_imports=[helper.make_opsetid("", 20)], ir_version=9)


def main(source: str) -> None:
    import onnx
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from safetensors.numpy import load_file

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        full = str(Path(folder) / "full.onnx")
        onnx.save(build(load_file(source)), full)
        quantize_dynamic(full, OUT, weight_type=QuantType.QInt8, per_channel=True)
    print(f"{OUT}: {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1])
