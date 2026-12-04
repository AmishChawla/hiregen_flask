import requests
from flask import Blueprint, abort, flash, jsonify, redirect, render_template, request, url_for
from flask_login import current_user, login_required
from flask_wtf.csrf import generate_csrf, validate_csrf
from wtforms.validators import ValidationError

import constants


crm_admin = Blueprint("crm_admin", __name__, url_prefix="/admin/crm")
STAGES = {"new": "New", "contacted": "Contacted", "in_discussion": "In discussion", "won": "Won", "lost": "Lost"}


@crm_admin.before_request
@login_required
def require_admin():
    if current_user.role != "admin":
        abort(403)
    if request.method == "POST":
        try:
            validate_csrf(request.form.get("csrf_token"))
        except ValidationError:
            abort(400, "Your session has expired. Reload the page and try again.")


@crm_admin.context_processor
def context():
    return {"crm_csrf": generate_csrf, "stages": STAGES}


def api(path, method="GET", data=None, params=None):
    try:
        reply = requests.request(
            method, constants.BASE_URL + "/admin/crm" + path,
            headers={"Authorization": f"Bearer {current_user.id}"},
            json=data, params=params, timeout=(3, 15),
        )
        return reply.json(), reply.status_code
    except (requests.RequestException, ValueError):
        return {"detail": "The CRM service is unavailable. Try again shortly."}, 503


def page_data(path, params=None):
    data, status = api(path, params=params)
    if status != 200:
        abort(status, error_text(data))
    return data


def error_text(data):
    detail = data.get("detail") if isinstance(data, dict) else None
    if isinstance(detail, list):
        return " ".join(f"{item['loc'][-1].replace('_', ' ').capitalize()}: {item['msg']}" for item in detail)
    return detail or "The CRM request failed."


def redirect_with_message(data, status, fallback, success_message):
    if status >= 400:
        flash(error_text(data), "error")
        return redirect(fallback, code=303)
    flash(success_message, "success")
    return redirect(url_for(".detail", lead_id=data["id"]), code=303)


@crm_admin.get("/")
def leads():
    filters = {key: request.args[key] for key in ("q", "stage", "follow_up") if request.args.get(key)}
    if "follow_up" not in filters and request.args.get("overdue") == "true":
        filters["follow_up"] = "overdue"
    records = page_data("/leads", {**filters, "page": request.args.get("page", 1)})
    return render_template("admin/crm/leads.html", records=records, filters=filters)


@crm_admin.get("/pipeline")
def pipeline():
    return render_template("admin/crm/pipeline.html", columns=page_data("/pipeline"))


@crm_admin.get("/inquiries")
def inquiries():
    filters = {key: request.args[key] for key in ("q", "status") if request.args.get(key)}
    records = page_data("/inquiries", {**filters, "page": request.args.get("page", 1)})
    return render_template("admin/crm/inquiries.html", records=records, filters=filters)


@crm_admin.post("/inquiries/<int:inquiry_id>/convert")
def convert(inquiry_id):
    data, status = api(f"/inquiries/{inquiry_id}/convert", "POST")
    return redirect_with_message(data, status, url_for(".inquiries"), "Lead opened.")


@crm_admin.route("/new", methods=["GET", "POST"])
@crm_admin.route("/leads/<int:lead_id>", methods=["GET", "POST"])
def detail(lead_id=None):
    path = f"/leads/{lead_id}" if lead_id is not None else "/leads"
    item = page_data(path) if lead_id is not None else {"stage": "new"}
    error = None
    if request.method == "POST":
        payload = {key: request.form.get(key, "") for key in
                   ("company_name", "contact_name", "contact_email", "contact_phone", "hiring_needs", "stage")}
        payload.update({key: request.form.get(key) or None for key in ("follow_up_on", "company_id", "job_id")})
        data, status = api(path, "PUT" if lead_id is not None else "POST", payload)
        if status < 400:
            return redirect_with_message(data, status, url_for(".leads"), "Lead saved.")
        if str(item.get("company_id") or "") != (payload["company_id"] or ""):
            item["linked_company"] = None
        if str(item.get("job_id") or "") != (payload["job_id"] or ""):
            item["linked_job"] = None
        item.update(payload)
        error = error_text(data)
    return render_template("admin/crm/detail.html", item=item, lead_id=lead_id, error=error)


@crm_admin.post("/leads/<int:lead_id>/stage")
def stage(lead_id):
    target_stage = request.form.get("stage")
    data, status = api(f"/leads/{lead_id}/stage", "PATCH", {"stage": target_stage})
    if status < 400:
        flash(f"Lead moved to {STAGES[target_stage]}.", "success")
        return redirect(url_for(".pipeline", _anchor=f"stage-{target_stage}"), code=303)
    flash(error_text(data), "error")
    return redirect(url_for(".pipeline"), code=303)


@crm_admin.post("/leads/<int:lead_id>/activities")
def activity(lead_id):
    payload = {"kind": request.form.get("kind"), "message": request.form.get("message")}
    data, status = api(f"/leads/{lead_id}/activities", "POST", payload)
    return redirect_with_message(data, status, url_for(".detail", lead_id=lead_id), "Activity logged.")


@crm_admin.get("/lookup/companies")
@crm_admin.get("/lookup/companies/<int:company_id>/jobs")
def lookup(company_id=None):
    path = f"/companies/{company_id}/jobs" if company_id is not None else "/companies"
    data, status = api(path, params={"q": request.args.get("q", "")})
    return jsonify(data), status
