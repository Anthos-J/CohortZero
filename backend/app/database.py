from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from .config import settings

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS simulations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'single',
    status TEXT NOT NULL DEFAULT 'pending',
    product_category INTEGER NOT NULL,
    age_min INTEGER NOT NULL,
    age_max INTEGER NOT NULL,
    gender_mix TEXT NOT NULL,
    income_tier TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    skepticism TEXT NOT NULL DEFAULT 'realistic',
    crowd_size INTEGER NOT NULL DEFAULT 75,
    ad_a_json TEXT NOT NULL,
    ad_b_json TEXT,
    ad_intel_json TEXT,
    brand_familiarity_override TEXT,
    hot_comments_json TEXT,
    clip_results_json TEXT,
    summary_json TEXT,
    clusters_json TEXT,
    reasoning_mode TEXT DEFAULT 'local_ml',
    reasoning_provider TEXT DEFAULT 'local_ml',
    actual_ctr REAL,
    actual_roas REAL,
    actual_notes TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS personas (
    id TEXT PRIMARY KEY,
    simulation_id TEXT NOT NULL,
    idx INTEGER NOT NULL,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    age INTEGER NOT NULL,
    gender INTEGER NOT NULL,
    annual_income REAL NOT NULL,
    display_income TEXT NOT NULL,
    monthly_disposable_budget REAL,
    number_of_purchases INTEGER NOT NULL,
    product_category INTEGER NOT NULL,
    loyalty_program INTEGER NOT NULL,
    brand_trust_flag INTEGER,
    archetype TEXT,
    network_role TEXT NOT NULL DEFAULT 'follower',
    skepticism_bias REAL NOT NULL DEFAULT 0.0,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agent_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    simulation_id TEXT NOT NULL,
    persona_id TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT 'A',
    round INTEGER NOT NULL DEFAULT 1,
    raw_ml_prob REAL NOT NULL,
    visual_modifier REAL NOT NULL DEFAULT 0.0,
    skepticism_modifier REAL NOT NULL DEFAULT 0.0,
    quant_buy_prob REAL,
    ssr_buy_score REAL,
    budget_fit_modifier REAL,
    hot_score REAL,
    adjusted_prob REAL NOT NULL,
    verdict TEXT NOT NULL,
    changed_mind INTEGER NOT NULL DEFAULT 0,
    influenced_by_persona_id TEXT,
    monologue TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE,
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS focus_group_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    simulation_id TEXT NOT NULL,
    persona_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE,
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS what_if_runs (
    id TEXT PRIMARY KEY,
    simulation_id TEXT NOT NULL,
    variant TEXT DEFAULT 'A',
    request_json TEXT NOT NULL,
    before_summary_json TEXT NOT NULL,
    after_summary_json TEXT NOT NULL,
    deltas_json TEXT NOT NULL,
    converted_personas_json TEXT NOT NULL,
    updated_clusters_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS report_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    simulation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    provider TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_personas_sim ON personas(simulation_id);
CREATE INDEX IF NOT EXISTS idx_responses_sim ON agent_responses(simulation_id, variant, round);
CREATE INDEX IF NOT EXISTS idx_focus_messages_sim_persona ON focus_group_messages(simulation_id, persona_id);
CREATE INDEX IF NOT EXISTS idx_what_if_sim ON what_if_runs(simulation_id);
CREATE INDEX IF NOT EXISTS idx_report_chat_sim ON report_chat_messages(simulation_id);
"""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(settings.database_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _add_missing_columns(
    conn: sqlite3.Connection,
    table: str,
    columns: list[tuple[str, str]],
) -> None:
    existing = {
        row["name"] for row in conn.execute(f"PRAGMA table_info({table});").fetchall()
    }
    for col_name, col_def in columns:
        if col_name not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def};")


def _ensure_migrations(conn: sqlite3.Connection) -> None:
    _add_missing_columns(
        conn,
        "simulations",
        [
            ("ad_intel_json", "TEXT"),
            ("brand_familiarity_override", "TEXT"),
            ("hot_comments_json", "TEXT"),
            ("reasoning_provider", "TEXT"),
        ],
    )
    _add_missing_columns(
        conn,
        "personas",
        [
            ("network_role", "TEXT NOT NULL DEFAULT 'follower'"),
            ("monthly_disposable_budget", "REAL"),
            ("brand_trust_flag", "INTEGER"),
        ],
    )
    _add_missing_columns(
        conn,
        "agent_responses",
        [
            ("quant_buy_prob", "REAL"),
            ("ssr_buy_score", "REAL"),
            ("budget_fit_modifier", "REAL"),
            ("hot_score", "REAL"),
            ("influenced_by_persona_id", "TEXT"),
        ],
    )


def init_db() -> None:
    """Create database file, core tables, and apply idempotent column migrations."""
    settings.database_path.parent.mkdir(parents=True, exist_ok=True)
    settings.uploads_dir.mkdir(parents=True, exist_ok=True)
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)
        _ensure_migrations(conn)


def get_db_health() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
        ).fetchall()
        tables = [row["name"] for row in rows]
        sim_count = conn.execute("SELECT COUNT(*) AS c FROM simulations;").fetchone()["c"]
    return {
        "connected": True,
        "database_path": str(settings.database_path),
        "tables": tables,
        "simulation_count": sim_count,
    }


def create_simulation_record(record: dict[str, Any]) -> None:
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO simulations (
                id, title, mode, status, product_category, age_min, age_max,
                gender_mix, income_tier, currency, skepticism, crowd_size,
                ad_a_json, ad_b_json, brand_familiarity_override,
                reasoning_mode, reasoning_provider, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                record["id"],
                record["title"],
                record["mode"],
                record["status"],
                record["product_category"],
                record["age_min"],
                record["age_max"],
                record["gender_mix"],
                record["income_tier"],
                record["currency"],
                record["skepticism"],
                record["crowd_size"],
                json.dumps(record["ad_a"]),
                json.dumps(record["ad_b"]) if record.get("ad_b") else None,
                record.get("brand_familiarity_override"),
                record["reasoning_mode"],
                record.get("reasoning_provider", "local_ml"),
                record["created_at"],
            ),
        )


def update_simulation_status(
    simulation_id: str,
    status: str,
    *,
    ad_intel: dict[str, Any] | None = None,
    hot_comments: dict[str, Any] | None = None,
    clip_results: dict[str, Any] | None = None,
    summary: dict[str, Any] | None = None,
    clusters: dict[str, Any] | None = None,
    reasoning_mode: str | None = None,
    reasoning_provider: str | None = None,
    completed_at: str | None = None,
) -> None:
    fields = ["status = ?"]
    params: list[Any] = [status]
    if ad_intel is not None:
        fields.append("ad_intel_json = ?")
        params.append(json.dumps(ad_intel))
    if hot_comments is not None:
        fields.append("hot_comments_json = ?")
        params.append(json.dumps(hot_comments))
    if clip_results is not None:
        fields.append("clip_results_json = ?")
        params.append(json.dumps(clip_results))
    if summary is not None:
        fields.append("summary_json = ?")
        params.append(json.dumps(summary))
    if clusters is not None:
        fields.append("clusters_json = ?")
        params.append(json.dumps(clusters))
    if reasoning_mode is not None:
        fields.append("reasoning_mode = ?")
        params.append(reasoning_mode)
    if reasoning_provider is not None:
        fields.append("reasoning_provider = ?")
        params.append(reasoning_provider)
    if completed_at is not None:
        fields.append("completed_at = ?")
        params.append(completed_at)
    params.append(simulation_id)
    with db_session() as conn:
        conn.execute(f"UPDATE simulations SET {', '.join(fields)} WHERE id = ?;", params)


def insert_personas(simulation_id: str, personas: list[dict[str, Any]]) -> None:
    with db_session() as conn:
        conn.execute("DELETE FROM personas WHERE simulation_id = ?;", (simulation_id,))
        conn.executemany(
            """
            INSERT INTO personas (
                id, simulation_id, idx, name, city, age, gender,
                annual_income, display_income, monthly_disposable_budget,
                number_of_purchases, product_category, loyalty_program,
                brand_trust_flag, archetype, network_role, skepticism_bias
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            [
                (
                    p["id"],
                    simulation_id,
                    p["idx"],
                    p["name"],
                    p["city"],
                    p["age"],
                    p["gender"],
                    p["annual_income"],
                    p["display_income"],
                    p.get("monthly_disposable_budget"),
                    p["number_of_purchases"],
                    p["product_category"],
                    p["loyalty_program"],
                    p.get("brand_trust_flag", p["loyalty_program"]),
                    p["archetype"],
                    p["network_role"],
                    p["skepticism_bias"],
                )
                for p in personas
            ],
        )


def insert_agent_responses(simulation_id: str, responses: list[dict[str, Any]]) -> None:
    if not responses:
        return
    now = utc_now_iso()
    with db_session() as conn:
        conn.executemany(
            """
            INSERT INTO agent_responses (
                simulation_id, persona_id, variant, round,
                raw_ml_prob, visual_modifier, skepticism_modifier,
                quant_buy_prob, ssr_buy_score, budget_fit_modifier, hot_score,
                adjusted_prob, verdict, changed_mind, influenced_by_persona_id,
                monologue, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            [
                (
                    simulation_id,
                    r["persona_id"],
                    r["variant"],
                    r["round"],
                    r["raw_ml_prob"],
                    r["visual_modifier"],
                    r["skepticism_modifier"],
                    r.get("quant_buy_prob"),
                    r.get("ssr_buy_score"),
                    r.get("budget_fit_modifier"),
                    r.get("hot_score"),
                    r["adjusted_prob"],
                    r["verdict"],
                    1 if r.get("changed_mind") else 0,
                    r.get("influenced_by_persona_id"),
                    r["monologue"],
                    r.get("created_at", now),
                )
                for r in responses
            ],
        )


def clear_simulation_run_data(simulation_id: str) -> None:
    with db_session() as conn:
        conn.execute("DELETE FROM agent_responses WHERE simulation_id = ?;", (simulation_id,))
        conn.execute("DELETE FROM personas WHERE simulation_id = ?;", (simulation_id,))


def get_simulation_row(simulation_id: str) -> dict[str, Any] | None:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM simulations WHERE id = ?;", (simulation_id,)
        ).fetchone()
    return dict(row) if row else None


def list_simulations_db(limit: int = 50) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, title, mode, status, product_category, currency,
                   skepticism, crowd_size, reasoning_mode, reasoning_provider,
                   summary_json, actual_ctr, actual_roas, created_at, completed_at
            FROM simulations
            ORDER BY created_at DESC
            LIMIT ?;
            """,
            (limit,),
        ).fetchall()
    items = []
    for r in rows:
        item = dict(r)
        raw_summary = item.pop("summary_json", None)
        item["summary"] = json.loads(raw_summary) if raw_summary else None
        items.append(item)
    return items


def get_simulation_detail_db(simulation_id: str) -> dict[str, Any] | None:
    row = get_simulation_row(simulation_id)
    if not row:
        return None

    with db_session() as conn:
        personas_rows = conn.execute(
            "SELECT * FROM personas WHERE simulation_id = ? ORDER BY idx ASC;",
            (simulation_id,),
        ).fetchall()
        responses_rows = conn.execute(
            "SELECT * FROM agent_responses WHERE simulation_id = ? ORDER BY variant ASC, round ASC, id ASC;",
            (simulation_id,),
        ).fetchall()
        messages_rows = conn.execute(
            "SELECT * FROM focus_group_messages WHERE simulation_id = ? ORDER BY id ASC;",
            (simulation_id,),
        ).fetchall()
        what_if_rows = conn.execute(
            "SELECT * FROM what_if_runs WHERE simulation_id = ? ORDER BY created_at DESC;",
            (simulation_id,),
        ).fetchall()
        report_chat_rows = conn.execute(
            "SELECT id, role, content, provider, created_at FROM report_chat_messages WHERE simulation_id = ? ORDER BY id ASC;",
            (simulation_id,),
        ).fetchall()

    responses_by_persona: dict[str, list[dict[str, Any]]] = {}
    for resp in responses_rows:
        r_dict = dict(resp)
        r_dict["changed_mind"] = bool(r_dict["changed_mind"])
        responses_by_persona.setdefault(r_dict["persona_id"], []).append(r_dict)

    messages_by_persona: dict[str, list[dict[str, Any]]] = {}
    for msg in messages_rows:
        m_dict = dict(msg)
        messages_by_persona.setdefault(m_dict["persona_id"], []).append(m_dict)

    personas = []
    for p in personas_rows:
        p_dict = dict(p)
        p_dict["responses"] = responses_by_persona.get(p_dict["id"], [])
        p_dict["chat_messages"] = messages_by_persona.get(p_dict["id"], [])
        personas.append(p_dict)

    what_if_runs = [_decode_what_if_row(dict(w)) for w in what_if_rows]

    return {
        "id": row["id"],
        "title": row["title"],
        "mode": row["mode"],
        "status": row["status"],
        "product_category": row["product_category"],
        "age_min": row["age_min"],
        "age_max": row["age_max"],
        "gender_mix": row["gender_mix"],
        "income_tier": row["income_tier"],
        "currency": row["currency"],
        "skepticism": row["skepticism"],
        "crowd_size": row["crowd_size"],
        "ad_a": json.loads(row["ad_a_json"]),
        "ad_b": json.loads(row["ad_b_json"]) if row["ad_b_json"] else None,
        "ad_intel": json.loads(row["ad_intel_json"]) if row.get("ad_intel_json") else None,
        "brand_familiarity_override": row.get("brand_familiarity_override"),
        "hot_comments": json.loads(row["hot_comments_json"]) if row.get("hot_comments_json") else None,
        "clip_results": json.loads(row["clip_results_json"]) if row["clip_results_json"] else None,
        "summary": json.loads(row["summary_json"]) if row["summary_json"] else None,
        "clusters": json.loads(row["clusters_json"]) if row["clusters_json"] else None,
        "reasoning_mode": row["reasoning_mode"],
        "reasoning_provider": row.get("reasoning_provider") or row["reasoning_mode"],
        "actual_ctr": row["actual_ctr"],
        "actual_roas": row["actual_roas"],
        "actual_notes": row["actual_notes"],
        "created_at": row["created_at"],
        "completed_at": row["completed_at"],
        "personas": personas,
        "what_if_runs": what_if_runs,
        "report_chat_messages": [dict(m) for m in report_chat_rows],
    }


def _decode_what_if_row(w: dict[str, Any]) -> dict[str, Any]:
    return {
        "what_if_id": w["id"],
        "simulation_id": w["simulation_id"],
        "variant": w["variant"],
        "request": json.loads(w["request_json"]),
        "before": json.loads(w["before_summary_json"]),
        "after": json.loads(w["after_summary_json"]),
        "deltas": json.loads(w["deltas_json"]),
        "converted_personas": json.loads(w["converted_personas_json"]),
        "updated_objection_clusters": json.loads(w["updated_clusters_json"]),
        "created_at": w["created_at"],
    }


def save_what_if_run(run_data: dict[str, Any]) -> None:
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO what_if_runs (
                id, simulation_id, variant, request_json,
                before_summary_json, after_summary_json, deltas_json,
                converted_personas_json, updated_clusters_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                run_data["what_if_id"],
                run_data["simulation_id"],
                run_data["variant"],
                json.dumps(run_data["request"]),
                json.dumps(run_data["before"]),
                json.dumps(run_data["after"]),
                json.dumps(run_data["deltas"]),
                json.dumps(run_data["converted_personas"]),
                json.dumps(run_data["updated_objection_clusters"]),
                run_data["created_at"],
            ),
        )


def list_what_if_runs(simulation_id: str) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM what_if_runs WHERE simulation_id = ? ORDER BY created_at DESC;",
            (simulation_id,),
        ).fetchall()
    return [_decode_what_if_row(dict(r)) for r in rows]


def get_report_chat_history(simulation_id: str) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, role, content, provider, created_at
            FROM report_chat_messages
            WHERE simulation_id = ?
            ORDER BY id ASC;
            """,
            (simulation_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def append_report_chat_exchange(
    simulation_id: str,
    user_message: str,
    assistant_reply: str,
    provider: str,
) -> list[dict[str, Any]]:
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO report_chat_messages (simulation_id, role, content, provider, created_at)
            VALUES (?, 'user', ?, ?, ?);
            """,
            (simulation_id, user_message, provider, now),
        )
        conn.execute(
            """
            INSERT INTO report_chat_messages (simulation_id, role, content, provider, created_at)
            VALUES (?, 'assistant', ?, ?, ?);
            """,
            (simulation_id, assistant_reply, provider, utc_now_iso()),
        )
        rows = conn.execute(
            """
            SELECT id, role, content, provider, created_at
            FROM report_chat_messages
            WHERE simulation_id = ?
            ORDER BY id ASC;
            """,
            (simulation_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_persona_context_db(simulation_id: str, persona_id: str) -> dict[str, Any] | None:
    with db_session() as conn:
        persona = conn.execute(
            "SELECT * FROM personas WHERE id = ? AND simulation_id = ?;",
            (persona_id, simulation_id),
        ).fetchone()
        if not persona:
            return None
        responses = conn.execute(
            """
            SELECT * FROM agent_responses
            WHERE simulation_id = ? AND persona_id = ?
            ORDER BY variant ASC, round ASC, id ASC;
            """,
            (simulation_id, persona_id),
        ).fetchall()
        messages = conn.execute(
            """
            SELECT id, role, content, created_at
            FROM focus_group_messages
            WHERE simulation_id = ? AND persona_id = ?
            ORDER BY id ASC;
            """,
            (simulation_id, persona_id),
        ).fetchall()
    return {
        "persona": dict(persona),
        "responses": [
            {**dict(r), "changed_mind": bool(r["changed_mind"])} for r in responses
        ],
        "messages": [dict(m) for m in messages],
    }


def append_focus_group_exchange(
    simulation_id: str,
    persona_id: str,
    user_message: str,
    assistant_reply: str,
) -> list[dict[str, Any]]:
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO focus_group_messages (simulation_id, persona_id, role, content, created_at)
            VALUES (?, ?, 'user', ?, ?);
            """,
            (simulation_id, persona_id, user_message, now),
        )
        conn.execute(
            """
            INSERT INTO focus_group_messages (simulation_id, persona_id, role, content, created_at)
            VALUES (?, ?, 'assistant', ?, ?);
            """,
            (simulation_id, persona_id, assistant_reply, utc_now_iso()),
        )
        rows = conn.execute(
            """
            SELECT id, role, content, created_at
            FROM focus_group_messages
            WHERE simulation_id = ? AND persona_id = ?
            ORDER BY id ASC;
            """,
            (simulation_id, persona_id),
        ).fetchall()
    return [dict(r) for r in rows]


def update_simulation_calibration(
    simulation_id: str,
    actual_ctr: float | None,
    actual_roas: float | None,
    actual_notes: str | None,
) -> dict[str, Any] | None:
    row = get_simulation_row(simulation_id)
    if not row:
        return None
    with db_session() as conn:
        conn.execute(
            """
            UPDATE simulations
            SET actual_ctr = ?, actual_roas = ?, actual_notes = ?
            WHERE id = ?;
            """,
            (actual_ctr, actual_roas, actual_notes, simulation_id),
        )
    summary = json.loads(row["summary_json"]) if row["summary_json"] else None
    predicted_ctr = None
    if summary and "variants" in summary:
        winner = summary.get("winner_variant", "A")
        variant_stats = summary["variants"].get(winner) or summary["variants"].get("A")
        if variant_stats:
            predicted_ctr = variant_stats.get("predicted_click_rate_percent")
    ctr_delta = (
        round(actual_ctr - predicted_ctr, 2)
        if (actual_ctr is not None and predicted_ctr is not None)
        else None
    )
    return {
        "simulation_id": simulation_id,
        "actual_ctr": actual_ctr,
        "actual_roas": actual_roas,
        "actual_notes": actual_notes,
        "predicted_ctr": predicted_ctr,
        "ctr_delta": ctr_delta,
    }
