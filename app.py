import os
import requests
from dotenv import load_dotenv
from datetime import datetime, timedelta
from functools import wraps
from urllib.parse import urlparse
import re
import html
from flask import (Flask, render_template, request, redirect, url_for,
                   session, flash, jsonify, abort, Response, g, get_flashed_messages)
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import case, func
from werkzeug.security import generate_password_hash, check_password_hash

load_dotenv()

TMDB_API_TOKEN = os.environ.get("TMDB_API_TOKEN")
TMDB_BASE_URL = "https://api.themoviedb.org/3"
TMDB_IMAGE_URL = "https://image.tmdb.org/t/p/w500"
# RAWG Video Game API
RAWG_API_KEY = os.environ.get("RAWG_API_KEY")
RAWG_BASE_URL = "https://api.rawg.io/api"
# RAW BOOK API  
GOOGLE_BOOKS_API_KEY = os.environ.get("GOOGLE_BOOKS_API_KEY")
GOOGLE_BOOKS_BASE_URL = "https://www.googleapis.com/books/v1"

GIPHY_API_KEY = os.environ.get("GIPHY_API_KEY", "")


app = Flask(__name__)
app.jinja_env.globals["GIPHY_API_KEY"] = GIPHY_API_KEY
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "dev-change-me")
db_url = os.environ.get("DATABASE_URL", "sqlite:///media.db")
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql://", 1)
app.config["SQLALCHEMY_DATABASE_URI"] = db_url
app.config["MAX_CONTENT_LENGTH"] = 3 * 1024 * 1024  # reject huge uploads
db = SQLAlchemy(app)

TYPES = ["game", "book", "movie", "show"]
STATUSES = ["want to", "in progress", "finished"]
MAX_AVATAR = 1_000_000  # bytes
FAV_SLOTS = 5           # favorites per category

# ---------- models ----------
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(30), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)


class MediaItem(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    title_key = db.Column(db.String(200), nullable=False)
    type = db.Column(db.String(10), nullable=False)

    # TMDB information
    tmdb_id = db.Column(db.Integer, nullable=True)
    poster = db.Column(db.String(500), nullable=True)
    description = db.Column(db.Text, nullable=True)
    release_date = db.Column(db.String(20), nullable=True)
    tmdb_rating = db.Column(db.Float, nullable=True)

    # RAWG video game information
    rawg_id = db.Column(db.Integer, nullable=True)
    rawg_rating = db.Column(db.Float, nullable=True)
    platforms = db.Column(db.Text, nullable=True)
    genres = db.Column(db.Text, nullable=True)

    # Google Books metadata
    google_books_id = db.Column(db.String(100), nullable=True)
    book_rating = db.Column(db.Float, nullable=True)
    authors = db.Column(db.Text, nullable=True)
    page_count = db.Column(db.Integer, nullable=True)

    __table_args__ = (
        db.UniqueConstraint("title_key", "type"),
    )


class Reply(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    post_id = db.Column(db.Integer, db.ForeignKey("post.id"), nullable=False)
    body = db.Column(db.String(400), nullable=False)
    gif_url = db.Column(db.String(500), nullable=True)
    created = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    user = db.relationship("User")


class Post(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    media_id = db.Column(db.Integer, db.ForeignKey("media_item.id"), nullable=False)
    rating = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(20), nullable=False)
    review = db.Column(db.Text, default="")

    contains_spoilers = db.Column(
        db.Boolean,
        nullable=False,
        default=False,
        server_default=db.false()
    )

    created = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    user = db.relationship("User")
    media = db.relationship("MediaItem")
    likes = db.relationship("Like", cascade="all, delete-orphan")
    replies = db.relationship(
        "Reply",
        order_by="Reply.created.asc()",
        cascade="all, delete-orphan",
    )
    notifications = db.relationship(
        "Notification",
        back_populates="post",
        cascade="all, delete-orphan",
    )


class Follow(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    follower_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    followed_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    __table_args__ = (db.UniqueConstraint("follower_id", "followed_id"),)


class DismissedRecommendation(db.Model):
    """Accounts a user chose not to see under "Suggested for you"."""
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False, index=True)
    dismissed_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    created = db.Column(db.DateTime, default=datetime.utcnow)
    __table_args__ = (db.UniqueConstraint("user_id", "dismissed_id"),)


class Like(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    post_id = db.Column(db.Integer, db.ForeignKey("post.id"), nullable=False)
    created = db.Column(db.DateTime, default=datetime.utcnow)
    __table_args__ = (db.UniqueConstraint("user_id", "post_id"),)


class Notification(db.Model):
    """Activity on my account: someone liked/replied to my post or followed me."""
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False, index=True)   # who is notified
    actor_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)              # who did it
    kind = db.Column(db.String(10), nullable=False)                                         # like / reply / follow
    post_id = db.Column(db.Integer, db.ForeignKey("post.id"), nullable=True)
    reply_id = db.Column(db.Integer, nullable=True)
    is_read = db.Column(db.Boolean, default=False, nullable=False)
    created = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    actor = db.relationship("User", foreign_keys=[actor_id])
    post = db.relationship("Post", back_populates="notifications")

class Profile(db.Model):
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), primary_key=True)
    bio = db.Column(db.String(300), default="")
    avatar = db.Column(db.LargeBinary)          # image bytes, None if not set
    avatar_mime = db.Column(db.String(20))
    updated = db.Column(db.DateTime, default=datetime.utcnow)


class Favorite(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    media_id = db.Column(db.Integer, db.ForeignKey("media_item.id"), nullable=False)
    position = db.Column(db.Integer, default=0)
    media = db.relationship("MediaItem")
    __table_args__ = (db.UniqueConstraint("user_id", "media_id"),)

# ---------- helpers ----------
def current_user():
    uid = session.get("uid")
    return db.session.get(User, uid) if uid else None


def login_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        if not current_user():
            return redirect(url_for("login"))
        return f(*a, **kw)
    return wrapper


@app.context_processor
def inject():
    me = current_user()
    liked = set()
    unread = 0
    if me:
        liked = {l.post_id for l in Like.query.filter_by(user_id=me.id)}
        unread = Notification.query.filter_by(user_id=me.id, is_read=False).count()
    return dict(me=me, liked_ids=liked, unread_count=unread,
                TYPES=TYPES, STATUSES=STATUSES)


def notify(user_id, actor_id, kind, post_id=None, reply_id=None):
    """Queue a notification (never for your own actions). Caller commits."""
    if user_id == actor_id:
        return
    db.session.add(Notification(user_id=user_id, actor_id=actor_id, kind=kind,
                                post_id=post_id, reply_id=reply_id))


def unnotify(user_id, actor_id, kind, post_id=None):
    """Remove a notification when the action is undone (unlike, unfollow)."""
    Notification.query.filter_by(user_id=user_id, actor_id=actor_id,
                                kind=kind, post_id=post_id).delete()


def get_or_create_media(title, mtype):
    title = " ".join(title.split())
    key = title.lower()
    item = MediaItem.query.filter_by(title_key=key, type=mtype).first()
    if not item:
        item = MediaItem(title=title, title_key=key, type=mtype)
        db.session.add(item)
        db.session.flush()
    return item

def save_tmdb_information(item, tmdb_id):

    if item.type not in ["movie", "show"]:
        return False

    if not TMDB_API_TOKEN:
        return False

    endpoint = "movie" if item.type == "movie" else "tv"

    headers = {
        "Authorization": f"Bearer {TMDB_API_TOKEN}",
        "accept": "application/json"
    }

    try:
        response = requests.get(
            f"{TMDB_BASE_URL}/{endpoint}/{tmdb_id}",
            headers=headers,
            params={"language": "en-US"},
            timeout=10
        )

        response.raise_for_status()
        data = response.json()

        # Verify that the selected title matches
        official_title = data.get("title") or data.get("name")

        if not official_title or (
            " ".join(official_title.split()).lower()
            != item.title_key
        ):
            return False

        # Save movie information
        item.tmdb_id = data["id"]
        item.description = data.get("overview", "")
        item.release_date = (
            data.get("release_date")
            or data.get("first_air_date")
            or ""
        )
        item.tmdb_rating = data.get("vote_average")

        poster_path = data.get("poster_path")

        item.poster = (
            TMDB_IMAGE_URL + poster_path
            if poster_path else None
        )

        return True

    except requests.RequestException:
        app.logger.exception("Unable to retrieve TMDB details")
        return False

def save_rawg_information(item, rawg_id):

    if item.type != "game":
        return False

    if not RAWG_API_KEY:
        return False

    try:
        response = requests.get(
            f"{RAWG_BASE_URL}/games/{rawg_id}",
            params={"key": RAWG_API_KEY},
            timeout=10
        )

        response.raise_for_status()
        data = response.json()

        # Verify that the selected game matches the title
        official_title = data.get("name")

        if not official_title or (
            " ".join(official_title.split()).lower()
            != item.title_key
        ):
            return False

        # Save game information
        item.rawg_id = data["id"]
        item.poster = data.get("background_image")
        item.description = data.get("description_raw") or ""
        item.release_date = data.get("released") or ""
        item.rawg_rating = data.get("rating")

        # Save supported platforms
        item.platforms = ", ".join(
            p["platform"]["name"]
            for p in (data.get("platforms") or [])
        )

        # Save game genres
        item.genres = ", ".join(
            g["name"]
            for g in (data.get("genres") or [])
        )

        return True

    except requests.RequestException:
        app.logger.warning("Unable to retrieve RAWG game details")
        return False

# Save Google Books metadata
def save_google_books_information(item, google_books_id):
    if item.type != "book" or not GOOGLE_BOOKS_API_KEY:
        return False

    try:
        response = requests.get(
            f"{GOOGLE_BOOKS_BASE_URL}/volumes/{google_books_id}",
            params={"key": GOOGLE_BOOKS_API_KEY},
            timeout=10
        )

        response.raise_for_status()

        book = response.json()
        info = book.get("volumeInfo", {})

        # Verify that the selected book matches the title
        title = info.get("title", "").strip()

        if title.lower() != item.title_key:
            return False

        # Retrieve the book cover
        poster = (info.get("imageLinks") or {}).get("thumbnail")

        if poster:
            poster = poster.replace("http://", "https://", 1)

        # Save book metadata
        item.google_books_id = google_books_id
        item.poster = poster
        description = info.get("description") or ""
        description = re.sub(r"<[^>]+>", " ", description)
        item.description = " ".join(html.unescape(description).split())
        item.release_date = info.get("publishedDate", "")
        item.book_rating = info.get("averageRating")
        item.authors = ", ".join(info.get("authors") or [])
        item.page_count = info.get("pageCount")

        return True

    except requests.RequestException:
        app.logger.warning("Unable to retrieve Google Books metadata.")
        return False

def sniff_image(data):
    """Return a mime type if data is a PNG/JPEG/GIF/WebP, else None (SVG is not allowed)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None

def avatar_versions():
    """{user_id: version} for users who have a picture. One query per request."""
    if not hasattr(g, "avatar_versions"):
        g.avatar_versions = {
            uid: int(upd.timestamp()) if upd else 0
            for uid, upd in db.session.query(Profile.user_id, Profile.updated)
                                      .filter(Profile.avatar.isnot(None))}
    return g.avatar_versions


app.jinja_env.globals["avatar_versions"] = avatar_versions

def favorites_for(uid):
    """{type: [MediaItem, ...]} in the user's chosen order."""
    out = {t: [] for t in TYPES}
    for f in Favorite.query.filter_by(user_id=uid).order_by(Favorite.position):
        out[f.media.type].append(f.media)
    return out

def title_states(user_ids=None):
    """{user_id: {media_id: (rating, status)}}: latest status, last non-zero rating."""
    q = Post.query.order_by(Post.created)
    if user_ids is not None:
        q = q.filter(Post.user_id.in_(user_ids))
    out = {}
    for p in q:
        cur = out.setdefault(p.user_id, {}).get(p.media_id, (0, p.status))
        out[p.user_id][p.media_id] = (p.rating or cur[0], p.status)
    return out


def similarity(a, b):
    """a, b: {media_id: (rating, status)} -> (percent, shared_count), or (None, 0)."""
    shared = set(a) & set(b)
    if not shared:
        return None, 0
    total = 0.0
    for m in shared:
        (ra, sa), (rb, sb) = a[m], b[m]
        if ra and rb:
            total += 1 - abs(ra - rb) / 4      # both rated: how close are the stars
        else:
            total += 1.0 if sa == sb else 0.6  # otherwise: same status counts more
    return round(total / len(shared) * 100), len(shared)


def taste_match(a_id, b_id):
    """Return (percent, shared_count) for two users."""
    states = title_states([a_id, b_id])
    return similarity(states.get(a_id, {}), states.get(b_id, {}))


def recommend_users(me_id, exclude_ids, limit=5):
    """Suggest users who've logged the same titles as me (any status).
    Ranked by number of shared titles, then by taste match."""
    states = title_states()
    mine = states.get(me_id)
    if not mine:
        return []
    out = []
    for uid, theirs in states.items():
        if uid == me_id or uid in exclude_ids:
            continue
        match, shared = similarity(mine, theirs)
        if shared:
            out.append({"user_id": uid, "shared": shared, "match": match,
                        "media_ids": list(set(mine) & set(theirs))})
    out.sort(key=lambda r: (-r["shared"], -r["match"]))
    out = out[:limit]
    users = {u.id: u for u in User.query.filter(User.id.in_([r["user_id"] for r in out]))}
    media = {m.id: m for m in MediaItem.query.filter(
        MediaItem.id.in_({m for r in out for m in r["media_ids"][:3]}))}
    return [{"user": users[r["user_id"]], "shared": r["shared"], "match": r["match"],
             "titles": [media[m].title for m in r["media_ids"][:3]]}
            for r in out]

# ---------- auth ----------
@app.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        if not (3 <= len(username) <= 30) or not username.replace("_", "").isalnum():
            flash("Username must be 3-30 letters, numbers or underscores.")
        elif len(password) < 8:
            flash("Password must be at least 8 characters.")
        elif User.query.filter(func.lower(User.username) == username.lower()).first():
            flash("That username is taken.", "error")
        else:
            u = User(username=username, password_hash=generate_password_hash(password))
            db.session.add(u)
            db.session.commit()
            session["uid"] = u.id
            flash("Welcome to Shelfie!", "success")
            return redirect(url_for("feed"))
    return render_template("auth.html", mode="register")


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        u = User.query.filter(
            func.lower(User.username) == request.form.get("username", "").strip().lower()
        ).first()
        if u and check_password_hash(u.password_hash, request.form.get("password", "")):
            session["uid"] = u.id
            return redirect(url_for("feed"))
        flash("Wrong username or password.", "error")
    return render_template("auth.html", mode="login")


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect(url_for("login"))


# ---------- TMDB API ----------
@app.route("/api/search")
@login_required
def search_media():

    query = request.args.get("q", "").strip()
    mtype = request.args.get("type", "movie")

    if not query:
        return jsonify([])

    if mtype not in ["movie", "show"]:
        return jsonify([])

    if not TMDB_API_TOKEN:
        return jsonify({"error": "TMDB token missing"}), 500

    endpoint = "movie" if mtype == "movie" else "tv"

    headers = {
        "Authorization": f"Bearer {TMDB_API_TOKEN}",
        "accept": "application/json"
    }

    params = {
        "query": query,
        "language": "en-US",
        "include_adult": "false"
    }

    try:
        response = requests.get(
            f"{TMDB_BASE_URL}/search/{endpoint}",
            headers=headers,
            params=params,
            timeout=10
        )

        response.raise_for_status()

        results = []

        for item in response.json().get("results", [])[:10]:

            poster = item.get("poster_path")

            results.append({
                "id": item["id"],
                "title": item.get("title") or item.get("name"),
                "description": item.get("overview", ""),
                "release_date": (
                    item.get("release_date")
                    or item.get("first_air_date")
                    or ""
                ),
                "poster": (
                    TMDB_IMAGE_URL + poster if poster else None
                ),
                "rating": item.get("vote_average", 0),
                "type": mtype
            })

        return jsonify(results)

    except requests.RequestException:
        return jsonify({
            "error": "Unable to retrieve media from TMDB."
        }), 502

# ---------- RAWG Game API ----------
@app.route("/api/games/search")
@login_required
def search_games():

    query = request.args.get("q", "").strip()

    if not query:
        return jsonify([])

    if not RAWG_API_KEY:
        return jsonify({"error": "RAWG API key missing"}), 500

    try:
        response = requests.get(
            f"{RAWG_BASE_URL}/games",
            params={
                "key": RAWG_API_KEY,
                "search": query,
                "page_size": 10
            },
            timeout=10
        )

        response.raise_for_status()

        results = []

        for game in response.json().get("results", []):

            results.append({
                "id": game["id"],
                "title": game.get("name"),
                "poster": game.get("background_image"),
                "release_date": game.get("released") or "",
                "rating": game.get("rating", 0),
                "platforms": ", ".join(
                    p["platform"]["name"]
                    for p in (game.get("platforms") or [])
                ),
                "genres": ", ".join(
                    g["name"]
                    for g in (game.get("genres") or [])
                ),
                "type": "game"
            })

        return jsonify(results)

    except requests.RequestException:
        return jsonify({
            "error": "Unable to retrieve games from RAWG."
        }), 502

# Google Books search
@app.route("/api/books/search")
@login_required
def search_books():
    query = request.args.get("q", "").strip()

    if not query:
        return jsonify([])

    if not GOOGLE_BOOKS_API_KEY:
        return jsonify({"error": "Google Books API key missing"}), 500

    try:
        response = requests.get(
            f"{GOOGLE_BOOKS_BASE_URL}/volumes",
            params={
                "q": query,
                "key": GOOGLE_BOOKS_API_KEY,
                "maxResults": 10,
                "printType": "books"
            },
            timeout=10
        )

        response.raise_for_status()

        results = []

        for book in response.json().get("items", []):
            info = book.get("volumeInfo", {})

            poster = (info.get("imageLinks") or {}).get("thumbnail")

            if poster:
                poster = poster.replace("http://", "https://", 1)

            results.append({
                "id": book["id"],
                "title": info.get("title", "Unknown title"),
                "authors": ", ".join(info.get("authors") or []),
                "poster": poster,
                "description": info.get("description", ""),
                "release_date": info.get("publishedDate", ""),
                "rating": info.get("averageRating"),
                "page_count": info.get("pageCount"),
                "type": "book"
            })

        return jsonify(results)

    except requests.RequestException:
        return jsonify({
            "error": "Unable to retrieve books from Google Books."
        }), 502

# ---------- feed & posting ----------
# ---------- feed & posting ----------
@app.route("/api/feed")
@app.route("/")
@login_required
def feed():
    me = current_user()
    ftype = request.args.get("type", "")

    ids = [f.followed_id for f in Follow.query.filter_by(
        follower_id=me.id
    )] + [me.id]

    q = Post.query.filter(Post.user_id.in_(ids))

    if ftype in TYPES:
        q = q.join(MediaItem).filter(MediaItem.type == ftype)

    posts = q.order_by(Post.created.desc()).limit(100).all()

    # Return only posts for AJAX requests
    if request.path == "/api/feed":
        return render_template(
            "_feed_posts.html",
            posts=posts,
            ftype=ftype,
            me=me
        ), 200, {"Cache-Control": "no-store"}

    # Return the entire page for normal requests
    return render_template(
        "feed.html",
        posts=posts,
        ftype=ftype
    )


@app.route("/post", methods=["POST"])
@login_required
def create_post():

    me = current_user()
    ajax = request.headers.get("X-Requested-With") == "fetch"

    def finish(ok=True):
        """AJAX: reply with JSON. Normal form: redirect back to the feed."""
        if ajax:
            message = " ".join(get_flashed_messages())
            return jsonify(ok=ok, message=message), (200 if ok else 400)
        return redirect(url_for("feed"))

    title = request.form.get("title", "").strip()
    mtype = request.form.get("type", "")
    status = request.form.get("status", "")

    try:
        rating = int(request.form.get("rating", ""))
    except ValueError:
        rating = 0

    if status != "finished":
        rating = 0

    review = request.form.get("review", "").strip()[:500]
    contains_spoilers = request.form.get("contains_spoilers") == "on"

    if (
        not title
        or len(title) > 200
        or mtype not in TYPES
        or status not in STATUSES
        or (status == "finished" and not 1 <= rating <= 5)
    ):
        flash("Please fill in the title, type and status (rate it if you've finished).")
        return finish(ok=False)

    # Get selected API IDs
    tmdb_id = request.form.get("tmdb_id", type=int)
    rawg_id = request.form.get("rawg_id", type=int)
    google_books_id = request.form.get("google_books_id", "").strip()

    # Find or create the media item
    item = get_or_create_media(title, mtype)

    # Save movie or TV show information
    if tmdb_id and tmdb_id > 0 and mtype in ["movie", "show"]:
        if item.tmdb_id is None:
            if not save_tmdb_information(item, tmdb_id):
                flash("Post saved, but movie details were unavailable.")

        elif item.tmdb_id != tmdb_id:
            db.session.rollback()
            flash("A different movie with this title already exists.")
            return finish(ok=False)

    # Save video game information
    if rawg_id and rawg_id > 0 and mtype == "game":
        if item.rawg_id is None:
            if not save_rawg_information(item, rawg_id):
                flash("Post saved, but game details were unavailable.")

        elif item.rawg_id != rawg_id:
            db.session.rollback()
            flash("A different game with this title already exists.")
            return finish(ok=False)

    # Save Google Books information
    if google_books_id and mtype == "book":

        # Validate Google Books ID
        if len(google_books_id) > 100 or not all(
            c.isascii() and (c.isalnum() or c in "-_")
            for c in google_books_id
        ):
            db.session.rollback()
            flash("Invalid Google Books ID.")
            return finish(ok=False)

        if item.google_books_id is None:
            if not save_google_books_information(item, google_books_id):
                flash("Post saved, but book details were unavailable.")

        elif item.google_books_id != google_books_id:
            db.session.rollback()
            flash("A different book with this title already exists.")
            return finish(ok=False)

    # Create the user's post
    db.session.add(
        Post(
            user_id=me.id,
            media_id=item.id,
            rating=rating,
            status=status,
            review=review,
            contains_spoilers=contains_spoilers
        )
    )

    db.session.commit()

    return finish()


@app.route("/post/<int:post_id>/edit", methods=["POST"])
@login_required
def edit_post(post_id):
    p = db.session.get(Post, post_id) or abort(404)

    if p.user_id != current_user().id:
        abort(403)

    status = request.form.get("status", "").strip()

    try:
        rating = int(request.form.get("rating", ""))
    except ValueError:
        rating = 0

    if status != "finished":
        rating = 0

    review = request.form.get("review", "").strip()[:500]

    if status not in STATUSES or (status == "finished" and not 1 <= rating <= 5):
        flash("Please choose a valid status (and a 1-5 rating if finished).")
        return redirect(request.referrer or url_for("feed"))

    p.status = status
    p.rating = rating
    p.review = review

    # Update spoiler status
    p.contains_spoilers = request.form.get("contains_spoilers") == "on"

    db.session.commit()

    flash("Post updated successfully!", "success")

    return redirect(request.referrer or url_for("feed"))


@app.route("/post/<int:post_id>/delete", methods=["POST"])
@login_required
def delete_post(post_id):
    p = db.session.get(Post, post_id) or abort(404)
    if p.user_id != current_user().id:
        abort(403)
    db.session.delete(p)
    db.session.commit()
    flash("Post deleted successfully!", "success")
    return redirect(request.referrer or url_for("feed"))


@app.route("/post/<int:post_id>/like", methods=["POST"])
@login_required
def like(post_id):
    me = current_user()
    p = db.session.get(Post, post_id) or abort(404)
    existing = Like.query.filter_by(user_id=me.id, post_id=p.id).first()
    if existing:
        db.session.delete(existing)
        unnotify(p.user_id, me.id, "like", post_id=p.id)
        liked = False
    else:
        db.session.add(Like(user_id=me.id, post_id=p.id))
        notify(p.user_id, me.id, "like", post_id=p.id)
        liked = True
    db.session.commit()
    return jsonify(liked=liked, count=Like.query.filter_by(post_id=p.id).count())


@app.route("/post/<int:post_id>/reply", methods=["POST"])
@login_required
def create_reply(post_id):
    me = current_user()
    post = db.session.get(Post, post_id) or abort(404)

    body = " ".join(request.form.get("body", "").split())[:400]
    gif_url = request.form.get("gif_url", "").strip()

    # Require text or a GIF
    if not body and not gif_url:
        flash("Please enter a reply or select a GIF.", "error")
        return redirect(request.referrer or url_for("feed"))

    # Validate the GIF URL
    if gif_url:
        try:
            parsed = urlparse(gif_url)
            host = parsed.hostname or ""

            valid_gif = (
                len(gif_url) <= 500
                and parsed.scheme == "https"
                and host in {
                    "media.giphy.com",
                    "media0.giphy.com",
                    "media1.giphy.com",
                    "media2.giphy.com",
                    "media3.giphy.com",
                    "media4.giphy.com"
                }
                and parsed.path.endswith(".gif")
                and not parsed.username
                and not parsed.password
                and parsed.port in (None, 443)
            )
        except ValueError:
            valid_gif = False

        if not valid_gif:
            flash("Invalid GIF selected.", "error")
            return redirect(request.referrer or url_for("feed"))

    # Create the reply
    reply = Reply(
        user_id=me.id,
        post_id=post.id,
        body=body,
        gif_url=gif_url or None
    )

    db.session.add(reply)
    db.session.flush()

    # Notify the post owner
    notify(
        post.user_id,
        me.id,
        "reply",
        post_id=post.id,
        reply_id=reply.id
    )

    db.session.commit()

    flash("Reply posted successfully!", "success")

    return redirect(request.referrer or url_for("feed"))

@app.route("/reply/<int:reply_id>/delete", methods=["POST"])
@login_required
def delete_reply(reply_id):
    reply = db.session.get(Reply, reply_id) or abort(404)
    if reply.user_id != current_user().id:
        abort(403)
    Notification.query.filter_by(reply_id=reply.id).delete()
    db.session.delete(reply)
    db.session.commit()
    flash("Reply deleted successfully!", "success")
    return redirect(request.referrer or url_for("feed"))


# ---------- profiles & follows ----------
@app.route("/user/<username>")
@login_required
def profile(username):
    me = current_user()
    u = User.query.filter(func.lower(User.username) == username.lower()).first() or abort(404)
    posts = Post.query.filter_by(user_id=u.id).order_by(Post.created.desc()).all()
    is_following = bool(Follow.query.filter_by(follower_id=me.id, followed_id=u.id).first())
    match, shared = (None, 0)
    if u.id != me.id:
        match, shared = taste_match(me.id, u.id)
    shelves = {s: [] for s in STATUSES}
    seen = set()
    for p in posts:  # newest first, so first hit per title is the current status
        if p.media_id not in seen:
            seen.add(p.media_id)
            shelves[p.status].append(p.media)
    return render_template(
        "profile.html", u=u, posts=posts, is_following=is_following,
        followers=Follow.query.filter_by(followed_id=u.id).count(),
        following=Follow.query.filter_by(follower_id=u.id).count(),
        match=match, shared=shared, shelves=shelves,
        prof=db.session.get(Profile, u.id), favs=favorites_for(u.id))


def _safe_next_url(fallback):
    target = request.form.get("next") or request.referrer
    if target and target.startswith("/") and not target.startswith("//"):
        return target
    return fallback

@app.route("/avatar/<username>")
@login_required
def avatar(username):
    u = User.query.filter(func.lower(User.username) == username.lower()).first() or abort(404)
    prof = db.session.get(Profile, u.id)
    if not prof or not prof.avatar:
        abort(404)
    resp = Response(prof.avatar, mimetype=prof.avatar_mime)
    resp.headers["Cache-Control"] = "private, max-age=3600"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@app.route("/settings/profile", methods=["GET", "POST"])
@login_required
def edit_profile():
    me = current_user()
    prof = db.session.get(Profile, me.id)
    if request.method == "POST":
        # validate the picture first so a bad upload doesn't half-save anything
        new_avatar = None
        f = request.files.get("avatar")
        if f and f.filename and not request.form.get("remove_avatar"):
            data = f.read(MAX_AVATAR + 1)
            if len(data) > MAX_AVATAR:
                flash("Picture is too big (max 1 MB).", "error")
                return redirect(url_for("edit_profile"))
            mime = sniff_image(data)
            if not mime:
                flash("Picture must be a PNG, JPEG, GIF or WebP image.")
                return redirect(url_for("edit_profile"))
            new_avatar = (data, mime)
        if not prof:
            prof = Profile(user_id=me.id)
            db.session.add(prof)
        prof.bio = request.form.get("bio", "").strip()[:300]
        if request.form.get("remove_avatar"):
            prof.avatar, prof.avatar_mime = None, None
        elif new_avatar:
            prof.avatar, prof.avatar_mime = new_avatar
        prof.updated = datetime.utcnow()

        # favorites: replace the whole set and attach API metadata if selected
        Favorite.query.filter_by(user_id=me.id).delete()
        seen = set()
        for t in TYPES:
            pos = 0
            for i in range(FAV_SLOTS):
                title = " ".join(request.form.get(f"fav_{t}_{i}", "").split())[:200]
                if not title:
                    continue
                item = get_or_create_media(title, t)
                if item.id in seen:
                    continue
                seen.add(item.id)

                # Attach API metadata if the user picked an autocomplete result
                api_id = request.form.get(f"fav_{t}_{i}_api_id", "").strip()
                if api_id:
                    if t in ["movie", "show"] and item.tmdb_id is None and api_id.isdigit():
                        save_tmdb_information(item, int(api_id))
                    elif t == "game" and item.rawg_id is None and api_id.isdigit():
                        save_rawg_information(item, int(api_id))
                    elif t == "book" and item.google_books_id is None:
                        if len(api_id) <= 100 and all(c.isascii() and (c.isalnum() or c in "-_") for c in api_id):
                            save_google_books_information(item, api_id)

                db.session.add(Favorite(user_id=me.id, media_id=item.id, position=pos))
                pos += 1

        db.session.commit()
        flash("Profile updated successfully!", "success")
        return redirect(url_for("profile", username=me.username))
    return render_template("edit_profile.html", prof=prof, favs=favorites_for(me.id),
                           FAV_SLOTS=FAV_SLOTS)

@app.route("/user/<username>/follow", methods=["POST"])
@login_required
def follow(username):
    me = current_user()
    u = User.query.filter_by(username=username).first() or abort(404)

    if u.id != me.id and not Follow.query.filter_by(
        follower_id=me.id, followed_id=u.id
    ).first():

        db.session.add(Follow(follower_id=me.id, followed_id=u.id))
        notify(u.id, me.id, "follow")
        db.session.commit()

        flash(f"You are now following @{u.username}!", "success")
    return redirect(_safe_next_url(url_for("people")))


@app.route("/user/<username>/unfollow", methods=["POST"])
@login_required
def unfollow(username):
    me = current_user()
    u = User.query.filter_by(username=username).first() or abort(404)

    f = Follow.query.filter_by(
        follower_id=me.id, followed_id=u.id
    ).first()

    if f:
        db.session.delete(f)
        unnotify(u.id, me.id, "follow")
        db.session.commit()
        flash(f"You unfollowed @{u.username}.", "success")
    
    return redirect(_safe_next_url(url_for("people")))

@app.route("/user/<username>/dismiss", methods=["POST"])
@login_required
def dismiss_recommendation(username):
    """Hide an account from my suggestions ("not interested")."""
    me = current_user()
    u = User.query.filter(func.lower(User.username) == username.lower()).first() or abort(404)

    if u.id != me.id and not DismissedRecommendation.query.filter_by(
            user_id=me.id, dismissed_id=u.id).first():
        db.session.add(DismissedRecommendation(user_id=me.id, dismissed_id=u.id))
        db.session.commit()

    if request.headers.get("X-Requested-With") == "fetch":
        return jsonify(ok=True)
    return redirect(_safe_next_url(url_for("people")))


@app.route("/people")
@login_required
def people():
    me = current_user()
    following = {f.followed_id for f in Follow.query.filter_by(follower_id=me.id)}

    # Optional search: usernames containing the text, best (prefix) matches first
    q = " ".join(request.args.get("q", "").split())[:30]
    query = User.query.filter(User.id != me.id)

    if q:
        # escape LIKE wildcards so "_" in a username is matched literally
        like = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = (query
                 .filter(User.username.ilike(f"%{like}%", escape="\\"))
                 .order_by(case((User.username.ilike(f"{like}%", escape="\\"), 0), else_=1),
                           User.username))
    else:
        query = query.order_by(User.username)

    users = query.all()

    # Suggestions are hidden while searching
    suggestions = []
    if not q:
        dismissed = {d for (d,) in db.session.query(DismissedRecommendation.dismissed_id)
                                             .filter(DismissedRecommendation.user_id == me.id)}
        suggestions = recommend_users(me.id, following | dismissed | {me.id})

    return render_template("people.html", users=users, following=following,
                           suggestions=suggestions, q=q)


# ---------- notifications ----------
@app.route("/notifications")
@login_required
def notifications():
    me = current_user()
    items = (Notification.query.filter_by(user_id=me.id)
             .order_by(Notification.created.desc()).limit(50).all())
    unread_ids = {n.id for n in items if not n.is_read}
    reply_ids = [n.reply_id for n in items if n.reply_id]
    replies = ({r.id: r for r in Reply.query.filter(Reply.id.in_(reply_ids))}
               if reply_ids else {})

    # Mark everything as read, then render in the same transaction so the
    # nav badge on this page already shows 0. Commit after rendering.
    Notification.query.filter_by(user_id=me.id, is_read=False).update(
        {"is_read": True}, synchronize_session=False)
    html = render_template("notifications.html", items=items,
                           unread_ids=unread_ids, replies=replies)
    db.session.commit()
    return html


@app.route("/api/notifications/count")
@login_required
def notifications_count():
    n = Notification.query.filter_by(user_id=current_user().id, is_read=False).count()
    return jsonify(count=n), 200, {"Cache-Control": "no-store"}


# ---------- media pages & trending ----------
@app.route("/media/<int:media_id>")
@login_required
def media(media_id):
    item = db.session.get(MediaItem, media_id) or abort(404)
    posts = Post.query.filter_by(media_id=item.id).order_by(Post.created.desc()).all()
    avg = db.session.query(func.avg(Post.rating)).filter(
        Post.media_id == item.id, Post.rating > 0).scalar()
    return render_template("media.html", item=item, posts=posts,
                           avg=round(avg, 2) if avg else None)


@app.route("/trending")
@login_required
def trending():
    ftype = request.args.get("type", "")
    since = datetime.utcnow() - timedelta(days=7)
    q = (db.session.query(Post, func.count(Like.id).label("n"))
         .join(Like, Like.post_id == Post.id).filter(Like.created >= since))
    if ftype in TYPES:
        q = q.join(MediaItem, Post.media_id == MediaItem.id).filter(MediaItem.type == ftype)
    rows = q.group_by(Post.id).order_by(func.count(Like.id).desc()).limit(20).all()
    return render_template("trending.html", posts=[r[0] for r in rows], ftype=ftype)


with app.app_context():
    db.create_all()

if __name__ == "__main__":
    app.run(debug=True)