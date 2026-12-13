from app import app, db
from sqlalchemy import inspect, text

with app.app_context():

    # Make sure we are updating SQLite only
    if db.engine.dialect.name != "sqlite":
        raise RuntimeError("Expected a SQLite database")

    # Get existing columns
    inspector = inspect(db.engine)
    existing_columns = {
        column["name"]
        for column in inspector.get_columns("media_item")
    }

    # New TMDB columns
    new_columns = {
        "tmdb_id": "INTEGER",
        "poster": "VARCHAR(500)",
        "description": "TEXT",
        "release_date": "VARCHAR(20)",
        "tmdb_rating": "FLOAT"
    }

    # Add missing columns
    with db.engine.begin() as connection:
        for name, data_type in new_columns.items():
            if name not in existing_columns:
                connection.execute(text(
                    f"ALTER TABLE media_item "
                    f"ADD COLUMN {name} {data_type}"
                ))
                print(f"Added: {name}")
            else:
                print(f"Already exists: {name}")

    print("Database updated successfully!")