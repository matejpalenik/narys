from flask import Flask

from file_routes import files


def build_app():
    app = Flask(__name__)
    app.register_blueprint(files, url_prefix="/api")
    app.register_blueprint(files, url_prefix="/v2", name="files_v2")
    return app
