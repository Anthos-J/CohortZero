from sentence_transformers import SentenceTransformer
from sklearn.cluster import KMeans

_model = None

def get_model():
    global _model
    if _model is None:
        _model = SentenceTransformer("all-MiniLM-L6-v2")
    return _model

def group_objections(comments, num_groups=3):
    if not comments:
        return []

    model = get_model()
    k = min(num_groups, len(comments))

    embeddings = model.encode(comments)
    kmeans = KMeans(n_clusters=k, random_state=42, n_init=10)
    labels = kmeans.fit_predict(embeddings)

    total = len(comments)
    clusters = []
    for group_id in range(k):
        group_texts = [comments[i] for i in range(total) if labels[i] == group_id]
        clusters.append({
            "group_id": group_id + 1,
            "count": len(group_texts),
            "percentage": round((len(group_texts) / total) * 100, 1),
            "comments": group_texts
        })

    clusters.sort(key=lambda x: x["count"], reverse=True)
    return clusters
