from flask import Blueprint, request

from storage import insert_file

files = Blueprint("files", __name__)


@files.post("/files")
def create_file():
    body = request.get_json(silent=True) or {}
    filename = body.get("filename")
    if not filename:
        return {"error": "filename required"}, 400

    insert_file(filename)
    return {"filename": filename}, 201


@files.get("/files")
def list_files():
    return {"files": []}, 200
