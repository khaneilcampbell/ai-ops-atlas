import statistics


def run(data):
    values = [v for v in data.get("values", []) if isinstance(v, (int, float))]
    return {"count": len(values), "median": statistics.median(values) if values else None}
