"""Deterministic Gyroid slice graph generation."""
import hashlib, json, math
import numpy as np


def gyroid_slice(x, y):
    return np.sin(x) * np.cos(y) + np.sin(y) + np.sin(x)


def generate_instance(n, k):
    if not isinstance(n, int) or isinstance(n, bool) or n < 1 or not isinstance(k, int) or isinstance(k, bool) or k < 0:
        raise ValueError("invalid graph size or instance index")
    coords = np.linspace(0.0, 2.0 * math.pi, 64, endpoint=False, dtype=np.float64)
    xx, yy = np.meshgrid(coords, coords, indexing="ij")
    field = gyroid_slice(xx, yy)
    eligible = np.column_stack((xx[np.abs(field) <= 0.35], yy[np.abs(field) <= 0.35]))
    if len(eligible) < n:
        raise RuntimeError(f"insufficient eligible points: {len(eligible)} for n={n}")
    seed = 20261226 + 1000 * n + k
    points = eligible[np.random.default_rng(seed).choice(len(eligible), n, replace=False)]
    adjacency = np.zeros((n, n), dtype=np.uint8)
    for i in range(n):
        for j in range(i + 1, n):
            if np.linalg.norm(points[i] - points[j]) <= 0.65:
                adjacency[i, j] = adjacency[j, i] = 1
    digest = hashlib.sha256(adjacency.tobytes()).hexdigest()
    record = {"schema":"heavenzfire.qave.instance.v1","n":n,"k":k,"seed":seed,
              "points":[[float(x),float(y)] for x,y in points],
              "adjacency":adjacency.astype(int).tolist(),"adjacency_sha256":digest}
    record["instance_sha256"] = hashlib.sha256(json.dumps(record,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    return record


def verify_instance(record):
    try:
        matrix = np.asarray(record["adjacency"], dtype=np.uint8)
        if matrix.shape != (record["n"], record["n"]) or not np.array_equal(matrix,matrix.T) or np.any(np.diag(matrix)):
            return False
        if hashlib.sha256(matrix.tobytes()).hexdigest() != record["adjacency_sha256"]:
            return False
        payload = {k:v for k,v in record.items() if k != "instance_sha256"}
        return hashlib.sha256(json.dumps(payload,sort_keys=True,separators=(",",":")).encode()).hexdigest() == record["instance_sha256"]
    except (KeyError, TypeError, ValueError):
        return False
