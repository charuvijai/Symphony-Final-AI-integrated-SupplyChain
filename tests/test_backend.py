from fastapi.testclient import TestClient

from backend.main import app


def test_dashboard_agents_scenario_and_copilot():
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ready"

        dashboard = client.get("/api/dashboard")
        assert dashboard.status_code == 200
        data = dashboard.json()
        assert data["dataset"]["rows"] > 120_000
        assert data["metrics"]["training_rows"] > 0
        assert data["metrics"]["validation_rows"] > 0
        assert len(data["categories"]) == 6
        assert len(data["daily_validation"]) == 28
        assert data["logs"]

        scenario = client.post("/api/scenario", json={
            "demand_shock": 0.2,
            "lead_time_increase": 0.5,
            "disrupted_suppliers": 1,
            "safety_stock_multiplier": 1.5,
        })
        assert scenario.status_code == 200
        result = scenario.json()
        assert result["monte_carlo"]["simulations"] == 500
        assert len(result["monte_carlo"]["p50"]) == 90
        assert 0 <= result["stockout_risk_pct"] <= 100

        answer = client.post("/api/copilot", json={"question": "What is forecast accuracy?"})
        assert answer.status_code == 200
        assert "chronological holdout" in answer.json()["answer"]

        weekly = client.get("/api/demand-forecast?category=all&granularity=weekly&method=all")
        assert weekly.status_code == 200
        w_data = weekly.json()
        assert len(w_data["series"]) == 26
        assert len(w_data["stacked_categories"]) == 6
        assert len(w_data["ape_distribution"]["counts"]) == 6
        assert len(w_data["category_table"]) == 6
        assert all(p["p10"] <= p["forecast"] <= p["p90"] for p in w_data["series"])

        monthly = client.get("/api/demand-forecast?category=Beauty&granularity=monthly&method=Seasonal_Naive_7")
        assert monthly.status_code == 200
        m_data = monthly.json()
        assert len(m_data["series"]) == 6
        assert len(m_data["stacked_categories"]) == 1
        assert m_data["stacked_categories"][0]["category"] == "Beauty"
        assert len(m_data["category_table"]) == 1
        assert m_data["summary"]["rows"] < w_data["summary"]["rows"]

        daily = client.get("/api/demand-forecast?category=all&granularity=daily&method=all")
        assert daily.status_code == 200
        assert len(daily.json()["series"]) == 28

        bad = client.get("/api/demand-forecast?category=NonExistent&granularity=weekly&method=all")
        assert bad.status_code == 400
