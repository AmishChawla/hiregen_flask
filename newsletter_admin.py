import requests
from flask import Blueprint, abort, jsonify, render_template, request
from flask_login import current_user, login_required
from flask_wtf.csrf import generate_csrf, validate_csrf
from wtforms.validators import ValidationError

import constants

newsletter_admin = Blueprint("newsletter_admin", __name__, url_prefix="/admin/newsletters")


@newsletter_admin.before_request
@login_required
def require_admin():
    if current_user.role != "admin":
        abort(403)
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        try:
            validate_csrf(request.headers.get("X-CSRF-Token"))
        except ValidationError:
            return jsonify(detail="Your session has expired. Reload the page and try again."), 400


@newsletter_admin.context_processor
def newsletter_context():
    return {"newsletter_csrf": generate_csrf}


def api_request(path="", method="GET", payload=None):
    try:
        response = requests.request(
            method, f"{constants.BASE_URL}/admin/newsletter-manager{path}",
            headers={"Authorization": f"Bearer {current_user.id}"},
            json=payload, timeout=(3, 20),
        )
    except requests.RequestException:
        return {"detail": "Newsletter service is unavailable."}, 503
    if response.status_code == 204:
        return None, 204
    try:
        return response.json(), response.status_code
    except ValueError:
        return {"detail": "Newsletter service returned an invalid response."}, 502


def api_page_data(path=""):
    data, status = api_request(path)
    if status != 200:
        abort(status)
    return data


def proxy(path=""):
    if request.content_length and request.content_length > 8 * 1024 * 1024:
        return jsonify(detail="The newsletter is too large."), 413
    payload = request.get_json() if request.method in {"POST", "PUT", "PATCH"} else None
    data, status = api_request(path, request.method, payload)
    return ("", 204) if status == 204 else (jsonify(data), status)


@newsletter_admin.get("/")
def manager():
    return render_template(
        "admin/newsletters/manager.html", newsletters=api_page_data(),
        test_mode=api_page_data("/mode")["test_mode"],
    )


@newsletter_admin.get("/new")
@newsletter_admin.get("/<int:newsletter_id>/edit")
def editor(newsletter_id=None):
    item = api_page_data(f"/{newsletter_id}") if newsletter_id is not None else None
    return render_template(
        "admin/newsletters/editor.html", item=item,
        test_mode=api_page_data("/mode")["test_mode"],
    )


@newsletter_admin.get("/sends/<int:send_id>")
def send_result(send_id):
    return render_template("admin/newsletters/result.html", result=api_page_data(f"/sends/{send_id}"))


@newsletter_admin.post("/data")
def create():
    return proxy()


@newsletter_admin.route("/data/<int:newsletter_id>", methods=["PUT", "DELETE"])
def item_data(newsletter_id):
    return proxy(f"/{newsletter_id}")


@newsletter_admin.patch("/data/<int:newsletter_id>/lock")
def lock(newsletter_id):
    return proxy(f"/{newsletter_id}/lock")


@newsletter_admin.post("/data/<int:newsletter_id>/send")
def send(newsletter_id):
    return proxy(f"/{newsletter_id}/send")


@newsletter_admin.post("/data/audience")
def audience():
    return proxy("/audience")


@newsletter_admin.post("/data/preview")
def preview():
    return proxy("/preview")


@newsletter_admin.get("/data/sends/<int:send_id>")
def send_status(send_id):
    return proxy(f"/sends/{send_id}")
