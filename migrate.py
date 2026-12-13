import sqlite3
from datetime import datetime
from sqlalchemy import create_engine, text
from getpass import getpass

# Connect to local SQLite database
local = sqlite3.connect(
    "file:instance/media.db?mode=ro",
    uri=True
)
local.row_factory = sqlite3.Row

# Connect to Neon PostgreSQL
url = getpass("Enter Neon DATABASE_URL: ").strip()
url = url.removeprefix("DATABASE_URL=").strip().strip("\"'")

# Use Psycopg 3
if url.startswith("postgres://"):
    url = url.replace(
        "postgres://", "postgresql+psycopg://", 1
    )
elif url.startswith("postgresql://"):
    url = url.replace(
        "postgresql://", "postgresql+psycopg://", 1
    )

if not url.startswith("postgresql+psycopg://"):
    raise ValueError("Invalid database URL.")

engine = create_engine(url)

user_map = {}
media_map = {}
post_map = {}

with engine.begin() as conn:

    # Transfer users or reuse existing accounts
    for row in local.execute('SELECT * FROM "user"'):

        existing = conn.execute(text("""
            SELECT id FROM "user"
            WHERE LOWER(username) = LOWER(:username)
        """), {
            "username": row["username"]
        }).first()

        if existing:
            while True:
                answer = input(
                    f"Merge account {row['username']}? (yes/no): "
                ).strip().lower()

                if answer == "yes":
                    break

                if answer == "no":
                    raise ValueError("Migration cancelled.")

                print("Please type yes or no.")

            user_map[row["id"]] = existing[0]
            print(f"Reusing account: {row['username']}")

        else:
            new_id = conn.execute(text("""
                INSERT INTO "user" (username, password_hash)
                VALUES (:username, :password_hash)
                RETURNING id
            """), dict(row)).scalar_one()

            user_map[row["id"]] = new_id
            print(f"Imported account: {row['username']}")

    print("Users transferred.")

    # Transfer media items
    for row in local.execute("SELECT * FROM media_item"):

        new_id = conn.execute(text("""
            INSERT INTO media_item (title, title_key, type)
            VALUES (:title, :title_key, :type)
            ON CONFLICT (title_key, type)
            DO UPDATE SET title_key = EXCLUDED.title_key
            RETURNING id
        """), dict(row)).scalar_one()

        media_map[row["id"]] = new_id

    print("Media items transferred.")

    # Transfer posts
    for row in local.execute("SELECT * FROM post"):

        data = dict(row)

        data["user_id"] = user_map[row["user_id"]]
        data["media_id"] = media_map[row["media_id"]]

        if isinstance(data["created"], str):
            data["created"] = datetime.fromisoformat(
                data["created"]
            )

        new_id = conn.execute(text("""
            INSERT INTO post
            (user_id, media_id, rating, status, review, created)
            VALUES
            (:user_id, :media_id, :rating, :status, :review, :created)
            RETURNING id
        """), data).scalar_one()

        post_map[row["id"]] = new_id

    print("Posts transferred.")

    # Transfer followers
    for row in local.execute("SELECT * FROM follow"):

        conn.execute(text("""
            INSERT INTO follow (follower_id, followed_id)
            VALUES (:follower_id, :followed_id)
            ON CONFLICT DO NOTHING
        """), {
            "follower_id": user_map[row["follower_id"]],
            "followed_id": user_map[row["followed_id"]]
        })

    print("Followers transferred.")

    # Transfer likes
    for row in local.execute('SELECT * FROM "like"'):

        created = row["created"]

        if isinstance(created, str):
            created = datetime.fromisoformat(created)

        conn.execute(text("""
            INSERT INTO "like" (user_id, post_id, created)
            VALUES (:user_id, :post_id, :created)
            ON CONFLICT DO NOTHING
        """), {
            "user_id": user_map[row["user_id"]],
            "post_id": post_map[row["post_id"]],
            "created": created
        })

    print("Likes transferred.")

# Close database connections
local.close()
engine.dispose()

print("Migration completed successfully!")