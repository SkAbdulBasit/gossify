import psycopg
from psycopg.rows import dict_row
from app.config import DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASS

def get_db():
    return psycopg.connect(
        host=DB_HOST,
        port=DB_PORT,
        dbname=DB_NAME,
        user=DB_USER,
        password=DB_PASS,
        row_factory=dict_row,
    )