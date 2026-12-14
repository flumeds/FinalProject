from app import app, db
from sqlalchemy import inspect, text

with app.app_context():

    # Make sure we are updating SQLite only
    if db.engine.dialect.name != "sqlite":
        raise RuntimeError("This script is for SQLite only.")

    inspector = inspect(db.engine)

    existing_columns = {
        column["name"]
        for column in inspector.get_columns("media_item")
    }

    new_columns = {
        "tmdb_id": "INTEGER",
        "poster": "VARCHAR(500)",
        "description": "TEXT",
        "release_date": "VARCHAR(20)",
        "tmdb_rating": "FLOAT",
        "rawg_id": "INTEGER",
        "rawg_rating": "FLOAT",
        "platforms": "TEXT",
        "genres": "TEXT",
        "google_books_id": "VARCHAR(100)",
        "book_rating": "FLOAT",
        "authors": "TEXT",
        "page_count": "INTEGER",
    }

    with db.engine.begin() as connection:
        for name, column_type in new_columns.items():

            if name not in existing_columns:
                connection.execute(
                    text(
                        f"ALTER TABLE media_item "
                        f"ADD COLUMN {name} {column_type}"
                    )
                )

                print(f"Added column: {name}")

            else:
                print(f"Column already exists: {name}")

    print("Database updated successfully!")