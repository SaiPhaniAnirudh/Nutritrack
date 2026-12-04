"""
Behavioral tests for security hardening, input validation, data integrity,
and live telemetry endpoints in backend/App.py.
"""
import os
import sys
import types

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))

import backend.App as backend_app
from backend.App import (
    BarcodeCache,
    ClinicalAuditEvent,
    ClinicalOverride,
    FoodLog,
    WorkoutLog,
    app,
    db,
)


@pytest.fixture
def client(tmp_path):
    app.config['TESTING'] = True
    with app.app_context():
        db.create_all()
        yield app.test_client()


@pytest.fixture
def mock_authed_user(monkeypatch):
    uid = "11111111-1111-1111-1111-111111111111"

    class _FakeAuth:
        def get_user(self, token):
            if token == "valid-test-jwt":
                u = types.SimpleNamespace(
                    id=uid,
                    email="tester@nutritrack.app",
                    user_metadata={"full_name": "Test Runner"},
                )
                return types.SimpleNamespace(user=u)
            raise Exception("Invalid test token")

    fake_supa = types.SimpleNamespace(auth=_FakeAuth())
    monkeypatch.setattr(backend_app, "supabase", fake_supa)
    return uid, {"Authorization": "Bearer valid-test-jwt"}


def test_sensitive_routes_reject_unauthenticated_requests(client):
    assert client.delete('/api/logs/1').status_code in (401, 500)
    assert client.post('/api/foods/barcode/12345678/learn', json={'name': 'Test'}).status_code in (401, 500)
    assert client.post('/api/clinical/override', json={'clinician_license_id': 'LIC-1'}).status_code in (401, 500)
    assert client.get('/api/clinical/audit-log').status_code in (401, 500)


def test_clinical_override_persists_and_records_audit_event(client, mock_authed_user):
    uid, headers = mock_authed_user
    res = client.post(
        '/api/clinical/override',
        headers=headers,
        json={
            'clinician_license_id': 'RD-98765',
            'custom_calorie_floor': 1450,
            'custom_protein_cap_g': 110,
            'notes': 'CKD Stage 2 guarded target',
        },
    )
    assert res.status_code == 200
    data = res.get_json()
    assert data['success'] is True
    assert data['override']['clinician_license_id'] == 'RD-98765'
    assert data['override']['custom_calorie_floor'] == 1450

    audit_res = client.get('/api/clinical/audit-log', headers=headers)
    assert audit_res.status_code == 200
    audit_data = audit_res.get_json()
    assert audit_data['active_override']['clinician_license_id'] == 'RD-98765'
    assert audit_data['total_safety_decisions_logged'] >= 1
    assert any(ev['event_type'] == 'CLINICIAN_OVERRIDE_APPLIED' for ev in audit_data['audit_events'])

    with app.app_context():
        assert ClinicalOverride.query.filter_by(user_id=uid, active=True).count() == 1
        assert ClinicalAuditEvent.query.filter_by(user_id=uid).count() >= 1


def test_barcode_learn_validates_and_blocks_verified_overwrite(client, mock_authed_user):
    _, headers = mock_authed_user

    bad = client.post('/api/foods/barcode/!!/learn', headers=headers, json={'name': 'Bad'})
    assert bad.status_code == 400

    with app.app_context():
        if not BarcodeCache.query.filter_by(barcode='999888777').first():
            db.session.add(BarcodeCache(
                barcode='999888777',
                name='Verified Oats',
                data_json='{"name":"Verified Oats","cal":150}',
                source='openfoodfacts',
            ))
            db.session.commit()

    conflict = client.post('/api/foods/barcode/999888777/learn', headers=headers, json={'name': 'Spoofed'})
    assert conflict.status_code == 409

    ok = client.post('/api/foods/barcode/555444333222/learn', headers=headers, json={
        'name': '<script>Protein Bar</script>',
        'cal': 210,
        'pro': 20,
    })
    assert ok.status_code == 200
    item = ok.get_json()['item']
    assert '<' not in item['name'] and '>' not in item['name']
    assert item['cal'] == 210.0


def test_parse_voice_scales_quantities_accurately(client):
    single = client.post('/api/ai/parse-voice', json={'transcript': 'apple'}).get_json()['items']
    double = client.post('/api/ai/parse-voice', json={'transcript': '2 apple'}).get_json()['items']
    half = client.post('/api/ai/parse-voice', json={'transcript': 'half apple'}).get_json()['items']
    assert len(single) == 1 and len(double) == 1 and len(half) == 1
    assert double[0]['cal'] == pytest.approx(single[0]['cal'] * 2, rel=1e-3)
    assert half[0]['cal'] == pytest.approx(single[0]['cal'] * 0.5, rel=1e-3)


def test_search_foods_returns_food_specific_micronutrients(client):
    apple = client.get('/api/foods/search?q=apple&limit=1').get_json()[0]
    chicken = client.get('/api/foods/search?q=chicken+breast&limit=1').get_json()[0]
    assert apple['fiber'] > 0 and apple['chol'] == 0
    assert chicken['fiber'] == 0 and chicken['chol'] > 0
    assert apple['sodium'] != chicken['sodium']


def test_csv_export_neutralizes_formula_injection(client, mock_authed_user):
    uid, headers = mock_authed_user
    # Ensure lazy user creation via /api/auth/me
    client.get('/api/auth/me', headers=headers)
    with app.app_context():
        db.session.add(FoodLog(
            user_id=uid,
            date='2026-12-04',
            meal_type='snack',
            name='=CMD("calc")',
            serving_size='+1+1',
            cal=100,
        ))
        db.session.commit()

    csv_res = client.get('/api/logs/export', headers=headers)
    assert csv_res.status_code == 200
    assert '87nutrients.csv' in csv_res.headers.get('Content-Disposition', '')
    text_body = csv_res.get_data(as_text=True)
    assert "'=CMD" in text_body
    assert "'+1+1" in text_body


def test_google_fit_does_not_fabricate_steps_when_unconnected(client, mock_authed_user):
    uid, headers = mock_authed_user
    status_res = client.get('/api/integrations/google-fit/status', headers=headers).get_json()
    assert status_res['connected'] is False

    sync_res = client.post('/api/integrations/google-fit/sync', headers=headers, json={}).get_json()
    assert sync_res['connected'] is False
    assert sync_res['synced'] is False
    assert sync_res['steps'] == 0
    assert sync_res['cal_burned'] == 0

    auto_res = client.post('/api/integrations/auto-sync', headers=headers).get_json()
    assert auto_res['connected'] is False
    assert auto_res['steps'] == 0

    with app.app_context():
        assert WorkoutLog.query.filter_by(user_id=uid).count() == 0


def test_analyze_menu_fails_honestly_when_llm_unavailable(client, monkeypatch):
    def _fail(*args, **kwargs):
        raise RuntimeError("LLM offline")

    monkeypatch.setattr(backend_app.requests, "post", _fail)
    res = client.post('/api/ai/analyze-menu', json={'image': 'ZmFrZQ=='})
    assert res.status_code == 503
    data = res.get_json()
    assert data['scan_failed'] is True
    assert data['dishes'] == []


def test_metrics_and_benchmark_endpoints_report_87_nutrients(client):
    health = client.get('/api/health/metrics').get_json()
    db_stats = client.get('/api/database/stats').get_json()
    bench = client.get('/api/benchmark/public').get_json()
    assert health['database']['nutrient_taxonomy_fields'] == 87
    assert db_stats['active_micronutrient_fields'] == 87
    assert bench['metrics']['active_micronutrient_taxonomy_fields'] == 87
    assert isinstance(db_stats['in_memory_reference_foods'], int) and db_stats['in_memory_reference_foods'] > 0


def test_routes_work_when_supabase_unconfigured(client, monkeypatch):
    monkeypatch.setattr(backend_app, "supabase", None)
    assert client.get('/api/auth/me').status_code == 401
    assert client.get('/api/auth/me', headers={'Authorization': 'Bearer tok'}).status_code == 500
    assert client.get('/api/coaching/glp1').status_code == 200
    voice = client.post('/api/ai/parse-voice', json={'transcript': '2 apples'})
    assert voice.status_code == 200
    assert len(voice.get_json()['items']) >= 1
    chat = client.post('/api/ai/chat', json={'message': 'Quick protein tip'})
    assert chat.status_code == 200
    corr = client.post('/api/ai/corrections', json={
        'original_food': 'Brown Rice', 'corrected_food': 'White Rice',
        'original_cal': 150, 'corrected_cal': 210,
    })
    assert corr.status_code == 201
