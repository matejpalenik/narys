import sqlite3

connection = sqlite3.connect(":memory:")
connection.execute("CREATE TABLE files (id INTEGER PRIMARY KEY, filename TEXT NOT NULL)")
