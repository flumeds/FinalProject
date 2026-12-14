from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash
from app import app, db, User, Post, Follow, Like, get_or_create_media

DATA = {
    "alice": [("book", "Dune", 5, "finished", "Slow start, unreal worldbuilding."),
              ("game", "Hades", 5, "finished", "Never gets old."),
              ("movie", "Arrival", 4, "finished", "Cried a little."),
              ("show", "Severance", 5, "in progress", "Episode 4 broke me.")],
    "bob":   [("book", "dune", 4, "finished", "Great but dense."),
              ("game", "Hades", 4, "finished", "Fun, a bit grindy."),
              ("movie", "Arrival", 5, "finished", "Best sci-fi in years."),
              ("game", "Elden Ring", 3, "in progress", "I keep dying.")],
    "carol": [("book", "Dune", 2, "finished", "Not for me."),
              ("show", "Severance", 3, "finished", "Style over substance."),
              ("movie", "Spirited Away", 5, "finished", "Perfect."),
              ("book", "Piranesi", 5, "want to", "Everyone says it's great.")],
    "dave":  [("game", "Hades", 5, "finished", "Best roguelike."),
              ("book", "Dune", 5, "in progress", "Halfway through."),
              ("show", "Severance", 4, "finished", "Strong finale.")],
}

with app.app_context():
    db.drop_all()
    db.create_all()
    users = {}
    for name in DATA:
        u = User(username=name, password_hash=generate_password_hash("password123"))
        db.session.add(u)
        users[name] = u
    db.session.flush()
    posts = []
    for i, (name, rows) in enumerate(DATA.items()):
        for j, (t, title, r, s, rev) in enumerate(rows):
            m = get_or_create_media(title, t)
            p = Post(user_id=users[name].id, media_id=m.id, rating=r, status=s, review=rev,
                     created=datetime.utcnow() - timedelta(hours=i * 5 + j))
            db.session.add(p)
            posts.append(p)
    for a, b in [("alice", "bob"), ("alice", "carol"), ("bob", "alice"),
                 ("carol", "alice"), ("dave", "alice"), ("alice", "dave")]:
        db.session.add(Follow(follower_id=users[a].id, followed_id=users[b].id))
    db.session.flush()
    for p in posts[:6]:
        for liker in ["alice", "bob", "dave"]:
            if users[liker].id != p.user_id:
                db.session.add(Like(user_id=users[liker].id, post_id=p.id))
    db.session.commit()
    print("Seeded. Log in as alice / password123 (also bob, carol, dave).")

aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa

