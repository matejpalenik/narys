import sqlite3

connection = sqlite3.connect(":memory:")
connection.execute("CREATE TABLE files (filename TEXT NOT NULL)")


def insert_file(filename):
    with connection:
        connection.execute("INSERT INTO files (filename) VALUES (?)", (filename,))
