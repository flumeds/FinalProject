const postDialog = document.getElementById("post-dialog");
if (postDialog) {
  document.getElementById("open-post").addEventListener("click", () => {
    postDialog.showModal();
    postDialog.querySelector("input[name=title]").focus();
  });
  document.getElementById("close-post").addEventListener("click", () => postDialog.close());
  postDialog.addEventListener("click", (e) => { if (e.target === postDialog) postDialog.close(); });

  // Rating is required when finished, and unavailable otherwise.
  const statusSel = postDialog.querySelector("select[name=status]");
  const ratingSel = postDialog.querySelector("select[name=rating]");
  if (statusSel && ratingSel) {
    const syncRating = () => {
      const finished = statusSel.value === "finished";
      ratingSel.disabled = !finished;
      ratingSel.required = finished;
      if (!finished) ratingSel.selectedIndex = 0;
    };
    statusSel.addEventListener("change", syncRating);
    syncRating();
  }
}

document.addEventListener("change", (e) => {
  const editStatus = e.target.closest("select[data-edit-status]");
  if (!editStatus) return;
  const ratingSel = document.getElementById(editStatus.dataset.editStatus);
  if (!ratingSel) return;
  const finished = editStatus.value === "finished";
  ratingSel.disabled = !finished;
  ratingSel.required = finished;
  if (!finished) ratingSel.selectedIndex = 0;
});

document.addEventListener("click", async (e) => {
  const likeBtn = e.target.closest("button.like");
  if (likeBtn) {
    likeBtn.disabled = true;

    try {
        const res = await fetch(
            `/post/${likeBtn.dataset.id}/like`,
            { method: "POST" }
        );

        if (res.ok) {
            const data = await res.json();

            likeBtn.classList.toggle("on", data.liked);
            likeBtn.querySelector("span").textContent = data.count;

            showToast(
                data.liked ? "Post liked!" : "Post unliked!",
                "success"
            );
        } else {
            showToast("Unable to update like.", "error");
        }

    } catch (error) {
        showToast("Something went wrong. Please try again.", "error");
    } finally {
        likeBtn.disabled = false;
    }

    return;
  }

  const toggleBtn = e.target.closest("[data-menu-toggle]");
  if (toggleBtn) {
    const menuId = toggleBtn.dataset.menuToggle;
    const targetMenu = document.getElementById(menuId);
    const willOpen = targetMenu && !targetMenu.classList.contains("open");
    document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open"));
    document.querySelectorAll("[data-menu-toggle]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (targetMenu && willOpen) {
      targetMenu.classList.add("open");
      toggleBtn.setAttribute("aria-expanded", "true");
    }
    return;
  }

  const editBtn = e.target.closest("[data-edit-toggle]");
  if (editBtn) {
    const form = document.getElementById(editBtn.dataset.editToggle);
    if (form) {
      form.hidden = !form.hidden;
    }
    document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open"));
    document.querySelectorAll("[data-menu-toggle]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    return;
  }

  const cancelBtn = e.target.closest("[data-edit-cancel]");
  if (cancelBtn) {
    const form = document.getElementById(cancelBtn.dataset.editCancel);
    if (form) {
      form.hidden = true;
    }
    return;
  }

  if (!e.target.closest(".menu-wrap")) {
    document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open"));
    document.querySelectorAll("[data-menu-toggle]").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }
});

// Media API search - TMDB, RAWG and Google Books
const mediaType = document.getElementById("media-type");
const mediaTitle = document.getElementById("media-title");
const mediaResults = document.getElementById("media-results");
const mediaPreview = document.getElementById("media-preview");
const tmdbId = document.getElementById("tmdb-id");
const rawgId = document.getElementById("rawg-id");
const googleBooksId = document.getElementById("google-books-id");

if (
    mediaType &&
    mediaTitle &&
    mediaResults &&
    mediaPreview &&
    tmdbId &&
    rawgId &&
    googleBooksId
) {
    let searchTimer;
    let searchVersion = 0;

    function clearResults() {
        mediaResults.replaceChildren();
        mediaResults.hidden = true;
    }

    function clearPreview() {
        mediaPreview.replaceChildren();
        mediaPreview.hidden = true;

        tmdbId.value = "";
        rawgId.value = "";
        googleBooksId.value = "";
    }

    function supportsSearch() {
        return mediaType.value === "movie" ||
               mediaType.value === "show" ||
               mediaType.value === "game" ||
               mediaType.value === "book";
    }

    // Change media type
    mediaType.addEventListener("change", () => {
        clearTimeout(searchTimer);
        searchVersion++;

        clearResults();
        clearPreview();

        mediaTitle.value = "";

        if (mediaType.value === "game") {
            mediaTitle.placeholder = "Search for a video game...";
        } else if (mediaType.value === "book") {
            mediaTitle.placeholder = "Search for a book...";
        } else if (supportsSearch()) {
            mediaTitle.placeholder = "Search for a movie or TV show...";
        } else {
            mediaTitle.placeholder = "Enter title...";
        }
    });

    // Search when the user types
    mediaTitle.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchVersion++;

        clearResults();
        clearPreview();

        const query = mediaTitle.value.trim();

        if (!supportsSearch() || query.length < 2) return;

        const version = searchVersion;
        const type = mediaType.value;

        searchTimer = setTimeout(() => {
            searchMedia(query, type, version);
        }, 400);
    });

    // Retrieve search results
    async function searchMedia(query, type, version) {
        mediaResults.hidden = false;
        mediaResults.textContent = "Searching...";

        try {
            let endpoint;

            if (type === "game") {
                endpoint = `/api/games/search?q=${encodeURIComponent(query)}`;
            } else if (type === "book") {
                endpoint = `/api/books/search?q=${encodeURIComponent(query)}`;
            } else {
                endpoint = `/api/search?q=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}`;
            }

            const response = await fetch(endpoint);

            if (!response.ok) {
                throw new Error("Search failed");
            }

            const results = await response.json();

            if (version !== searchVersion) return;

            mediaResults.replaceChildren();

            if (results.length === 0) {
                mediaResults.textContent = "No results found.";
                return;
            }

            results.forEach(item => {
                const result = document.createElement("button");

                result.type = "button";
                result.className = "media-result";

                if (item.poster) {
                    const poster = document.createElement("img");
                    poster.src = item.poster;
                    poster.alt = item.title;
                    result.appendChild(poster);
                }

                const info = document.createElement("div");
                info.className = "media-result-info";

                const title = document.createElement("strong");
                title.textContent = item.title;

                const year = document.createElement("small");
                year.textContent = item.release_date
                    ? item.release_date.slice(0, 4)
                    : "Unknown release date";

                info.appendChild(title);
                info.appendChild(year);

                // Display authors for books
                if (item.type === "book" && item.authors) {
                    const authors = document.createElement("small");
                    authors.textContent = item.authors;
                    info.appendChild(authors);
                }

                result.appendChild(info);

                result.addEventListener("click", () => {
                    selectMedia(item);
                });

                mediaResults.appendChild(result);
            });

        } catch (error) {
            if (version !== searchVersion) return;

            mediaResults.textContent =
                "Search unavailable. You can enter the title manually.";

            console.error(error);
        }
    }

    // Select a media item
    function selectMedia(item) {
        clearTimeout(searchTimer);
        searchVersion++;

        mediaTitle.value = item.title;

        clearResults();
        clearPreview();

        // Store the correct API ID
        if (item.type === "game") {
            rawgId.value = item.id;
        } else if (item.type === "book") {
            googleBooksId.value = item.id;
        } else {
            tmdbId.value = item.id;
        }

        mediaPreview.hidden = false;

        if (item.poster) {
            const poster = document.createElement("img");
            poster.src = item.poster;
            poster.alt = item.title;
            mediaPreview.appendChild(poster);
        }

        const info = document.createElement("div");

        const title = document.createElement("h3");
        title.textContent = item.title;

        const release = document.createElement("p");
        release.textContent = item.release_date
            ? `${item.type === "book" ? "Published" : "Released"}: ${item.release_date}`
            : "Release date unavailable";

        const description = document.createElement("p");

        if (item.type === "game") {
            description.textContent =
                `Platforms: ${item.platforms || "Unknown"}`;
        } else if (item.type === "book") {
            description.textContent =
                `Authors: ${item.authors || "Unknown"}`;
        } else {
            description.textContent =
                item.description || "No description available.";
        }

        info.appendChild(title);
        info.appendChild(release);
        info.appendChild(description);

        // Display page count for books
        if (item.type === "book" && item.page_count) {
            const pages = document.createElement("p");
            pages.textContent = `Pages: ${item.page_count}`;
            info.appendChild(pages);
        }

        mediaPreview.appendChild(info);
    }
}


// Expand and collapse additional replies
document.addEventListener("click", (e) => {

    const button = e.target.closest("[data-toggle-replies]");

    if (!button) return;

    const container = button.closest(".replies");

    const extraReplies = container.querySelectorAll(
        "[data-extra-reply]"
    );

    const expanded =
        button.getAttribute("aria-expanded") === "true";

    extraReplies.forEach(reply => {
        reply.hidden = expanded;
    });

    button.setAttribute("aria-expanded", String(!expanded));

    if (expanded) {
        const count = Number(button.dataset.hiddenCount);

        button.textContent =
            `See ${count} more ${count === 1 ? "reply" : "replies"}`;
    } else {
        button.textContent = "Hide replies";
    }
});

// ---------- AJAX Live Feed ----------

const liveFeed = document.getElementById("live-feed");

if (liveFeed) {

    let updatingFeed = false;
    const pendingPostIds = new Set();

    // Banner shown when other people have posted. New posts are NOT inserted
    // automatically; the user chooses when to load them.
    const bannerWrap = document.createElement("div");
    bannerWrap.className = "new-posts-wrap";
    bannerWrap.hidden = true;
    bannerWrap.setAttribute("role", "status");
    bannerWrap.setAttribute("aria-live", "polite");

    const bannerBtn = document.createElement("button");
    bannerBtn.type = "button";
    bannerBtn.className = "new-posts-banner";
    bannerWrap.appendChild(bannerBtn);
    liveFeed.before(bannerWrap);

    function updateBanner(count = pendingPostIds.size) {
        bannerWrap.hidden = count === 0;

        if (count > 0) {
            bannerBtn.textContent =
                `↑ ${count} new ${count === 1 ? "post" : "posts"} · Show`;
        }
    }

    bannerBtn.addEventListener("click", async () => {
        if (bannerBtn.disabled) return;

        bannerBtn.disabled = true;

        try {
            if (typeof window.refreshFeed === "function") {
                await window.refreshFeed();
            } else {
                await updateFeed(true);
            }

            pendingPostIds.clear();
            updateBanner(0);
            window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (error) {
            console.error("Failed to load new posts from banner:", error);
            if (typeof showToast === "function") {
                showToast("Could not load new posts. Try refreshing.", "error");
            }
        } finally {
            bannerBtn.disabled = false;
        }
    });

    // Check whether a user is interacting with a post
    function isInteracting(post) {
        return (
            post.contains(document.activeElement) ||
            post.querySelector(".edit-form:not([hidden])") ||
            post.querySelector(".menu.open") ||
            post.querySelector(".like:disabled") ||
            post.querySelector('.reply-form input[name="body"]')?.value.trim() ||
            post.querySelector(".gif-picker:not([hidden])") ||
            post.querySelector('.reply-form input[name="gif_url"]')?.value.trim()
        );
    }

    // Automatically retrieve updated posts
    // showNew = true inserts new posts; otherwise they only trigger the banner
    async function updateFeed(showNew = false) {

        if (updatingFeed || document.hidden) return;

        updatingFeed = true;

        try {
            // Preserve the selected category filter
            const params = window.location.search;

            const response = await fetch(`/api/feed${params}`, {
                cache: "no-store"
            });

            if (!response.ok || response.redirected) return;

            const html = await response.text();

            // Convert returned HTML into DOM elements
            const temporary = document.createElement("div");
            convertLocalTimes(temporary);

            const incomingPosts = temporary.querySelectorAll(
                "[data-post-id]"
            );

            const existingPosts = new Map();

            liveFeed.querySelectorAll("[data-post-id]").forEach(post => {
                existingPosts.set(post.dataset.postId, post);
            });

            const incomingIds = new Set();
            const pendingIds = new Set();
            const feedWasEmpty = existingPosts.size === 0;

            // Walk oldest to newest so a new post's next sibling is already
            // in place when we insert it (keeps multiple new posts in order)
            [...incomingPosts].reverse().forEach(newPost => {

                const id = newPost.dataset.postId;
                incomingIds.add(id);

                const oldPost = existingPosts.get(id);

                // Existing post
                if (oldPost) {

                    // Do not interrupt typing or editing
                    if (isInteracting(oldPost)) return;

                    // Preserve expanded replies
                    const oldToggle = oldPost.querySelector(
                        "[data-toggle-replies]"
                    );

                    const newToggle = newPost.querySelector(
                        "[data-toggle-replies]"
                    );

                    if (
                        oldToggle?.getAttribute("aria-expanded") === "true"
                        && newToggle
                    ) {
                        newPost.querySelectorAll(
                            "[data-extra-reply]"
                        ).forEach(reply => {
                            reply.hidden = false;
                        });

                        newToggle.setAttribute("aria-expanded", "true");
                        newToggle.textContent = "Hide replies";
                    }

                    // Preserve expanded media descriptions
                    const oldDescriptionToggle = oldPost.querySelector(
                        "[data-toggle-description]"
                    );

                    const newDescriptionToggle = newPost.querySelector(
                        "[data-toggle-description]"
                    );

                    if (
                        oldDescriptionToggle?.getAttribute("aria-expanded") === "true"
                        && newDescriptionToggle
                    ) {
                        newPost.querySelector("[data-description-short]").hidden = true;
                        newPost.querySelector("[data-description-full]").hidden = false;

                        newDescriptionToggle.setAttribute("aria-expanded", "true");
                        newDescriptionToggle.textContent = "Show less";
                    }

                    // Preserve revealed spoiler reviews
                    const oldSpoiler = oldPost.querySelector(".spoiler-toggle");
                    const newSpoiler = newPost.querySelector(".spoiler-toggle");

                    if (
                        oldSpoiler?.getAttribute("aria-expanded") === "true" &&
                        newSpoiler &&
                        oldPost.querySelector(".spoiler-content")?.textContent ===
                        newPost.querySelector(".spoiler-content")?.textContent
                    ) {
                        newPost.querySelector(".spoiler-warning").hidden = true;
                        newPost.querySelector(".spoiler-content").hidden = false;

                        newSpoiler.setAttribute("aria-expanded", "true");
                        newSpoiler.textContent = "Hide spoilers";
                    }

                    // Replace only if the content changed
                    if (oldPost.outerHTML !== newPost.outerHTML) {
                        oldPost.replaceWith(newPost);
                    }

                } else {

                    // Hold new posts back until the user asks for them
                    // (an empty feed has nothing to disturb, so fill it)
                    if (!showNew && !feedWasEmpty) {
                        pendingIds.add(id);
                        return;
                    }

                    // Add a newly created post in feed order
                    const nextPost = newPost.nextElementSibling;
                    const nextId = nextPost?.dataset.postId;

                    const nextExisting = nextId
                        ? existingPosts.get(nextId)
                        : null;

                    if (nextExisting && nextExisting.isConnected) {
                        nextExisting.before(newPost);
                    } else {
                        liveFeed.appendChild(newPost);
                    }

                    existingPosts.set(id, newPost);
                }
            });

            // Remove posts that were deleted
            existingPosts.forEach((post, id) => {
                if (!incomingIds.has(id) && !isInteracting(post)) {
                    post.remove();
                }
            });

            // Remove the empty-feed message when posts appear
            if (liveFeed.querySelector("[data-post-id]")) {
                liveFeed.querySelectorAll(":scope > p.muted")
                    .forEach(message => message.remove());
            } else if (incomingPosts.length === 0) {
                liveFeed.innerHTML = html;
            }

            // Show or hide the "new posts" banner
            updateBanner(pendingIds.size);

        } catch (error) {
            console.error("Unable to update feed:", error);
        } finally {
            updatingFeed = false;
        }
    }

           // Let other code (like creating a post) refresh the feed right away
          window.refreshFeed = async () => {
            while (updatingFeed) {
              await new Promise(resolve => setTimeout(resolve, 100));
        }
        await updateFeed(true);
    };

    // Check for updates every 5 seconds
    setInterval(() => updateFeed(true), 5000);
}

// ---------- Notification badge ----------

const notifBadge = document.getElementById("notif-badge");

if (notifBadge) {
    async function refreshNotifBadge() {
        if (document.hidden) return;

        try {
            const response = await fetch("/api/notifications/count", {
                cache: "no-store"
            });

            if (!response.ok || response.redirected) return;

            const data = await response.json();

            notifBadge.textContent = data.count;
            notifBadge.hidden = data.count === 0;
        } catch (error) {
            console.error("Unable to update notifications:", error);
        }
    }

    // Check for new activity every 15 seconds
    setInterval(refreshNotifBadge, 5000);
}

    // ---------- Create a post without reloading the page ----------

function showFlash(text) {
    const box = document.createElement("div");
    box.className = "flash";
    box.textContent = text;
    document.querySelector("main").prepend(box);
    setTimeout(() => box.remove(), 5000);
}

document.addEventListener("submit", async (e) => {
    const form = e.target.closest("#post-dialog form.postform");

    if (!form) return;

    e.preventDefault();

    const button = form.querySelector("button:not([type=button])");
    const oldMessage = form.querySelector(".form-message");

    if (oldMessage) oldMessage.remove();

    button.disabled = true;

    try {
        const response = await fetch(form.action, {
            method: "POST",
            body: new FormData(form),
            headers: { "X-Requested-With": "fetch" }
        });

        // Logged out: let the normal form handle it
        if (response.redirected) {
            form.submit();
            return;
        }

        const data = await response.json();

        // Show the error inside the form and keep what was typed
        if (!data.ok) {
            const box = document.createElement("div");
            box.className = "flash form-message";
            box.style.gridColumn = "1 / -1";
            box.textContent = data.message || "Could not save your post.";
            form.prepend(box);
            return;
        }

        // Success: reset the form, close the dialog and show the new post
        form.reset();
        form.querySelector("#media-type")?.dispatchEvent(new Event("change"));
        form.querySelector("select[name=status]")?.dispatchEvent(new Event("change"));
        postDialog.close();

        showToast(data.message || "Post successfully uploaded!", "success");

        if (typeof window.refreshFeed === "function") {
            await window.refreshFeed();
}

    } catch (error) {
        console.error("Unable to create post:", error);

        const box = document.createElement("div");
        box.className = "flash form-message";
        box.style.gridColumn = "1 / -1";
        box.textContent = "Something went wrong. Please try again.";
        form.prepend(box);

    } finally {
        button.disabled = false;
    }
});


// ---------- Live notifications page ----------

const notifList = document.getElementById("notif-list");

if (notifList) {
    async function refreshNotifList() {
        if (document.hidden) return;

        try {
            // Only load the full list when there is something new
            const countResponse = await fetch("/api/notifications/count", {
                cache: "no-store"
            });

            if (!countResponse.ok || countResponse.redirected) return;

            const { count } = await countResponse.json();

            if (count === 0) return;

            const pageResponse = await fetch("/notifications", {
                cache: "no-store"
            });

            if (!pageResponse.ok || pageResponse.redirected) return;

            const doc = new DOMParser().parseFromString(
                await pageResponse.text(),
                "text/html"
            );

            const existingIds = new Set(
                [...notifList.querySelectorAll("[data-notif-id]")]
                    .map(item => item.dataset.notifId)
            );

            const fresh = [...doc.querySelectorAll("#notif-list [data-notif-id]")]
                .filter(item => !existingIds.has(item.dataset.notifId));

            if (fresh.length > 0) {
                notifList.querySelectorAll("[data-empty]")
                    .forEach(message => message.remove());

                notifList.prepend(...fresh);
            }
        } catch (error) {
            console.error("Unable to update notifications:", error);
        }
    }

    // Check for new notifications every 5 seconds
    setInterval(refreshNotifList, 5000);
}

// ---------- Reply without reloading the page ----------

document.addEventListener("submit", async (e) => {
    const form = e.target.closest("form.reply-form");

    if (!form) return;

    e.preventDefault();

    const input = form.querySelector('input[name="body"]');
    const gifInput = form.querySelector('input[name="gif_url"]');
    const button = form.querySelector('button[type="submit"]')
        || form.querySelector("button");

    const body = input?.value.trim() || "";
    const gifUrl = gifInput?.value.trim() || "";

    // Allow text, GIFs, or both
    if (!body && !gifUrl) return;

    // Prevent duplicate submissions
    if (form.dataset.submitting === "true") return;

    form.dataset.submitting = "true";
    button.disabled = true;

    try {
        const response = await fetch(form.action, {
            method: "POST",
            body: new FormData(form),
            headers: {
                "X-Requested-With": "fetch"
            }
        });

        if (!response.ok) {
            throw new Error("Unable to submit reply.");
        }

        // Handle Flask redirects without submitting again
        if (response.redirected) {
            window.location.assign(response.url);
            return;
        }

        const temporary = document.createElement("div");
        temporary.innerHTML = await response.text();

        const oldPost = form.closest("[data-post-id]");

        const newPost = [...temporary.querySelectorAll("[data-post-id]")]
            .find(post => post.dataset.postId === oldPost?.dataset.postId);

        if (!newPost || !oldPost) {
            window.location.reload();
            return;
        }

        // Show all replies
        const toggle = newPost.querySelector("[data-toggle-replies]");

        if (toggle) {
            newPost.querySelectorAll("[data-extra-reply]")
                .forEach(reply => {
                    reply.hidden = false;
                });

            toggle.setAttribute("aria-expanded", "true");
            toggle.textContent = "Hide replies";
        }

        oldPost.replaceWith(newPost);

        showToast("Reply posted successfully!", "success");

    } catch (error) {
        console.error("Reply error:", error);

        showToast(
            "Unable to confirm reply. Refresh before trying again.",
            "error"
        );

    } finally {
        form.dataset.submitting = "false";
        button.disabled = false;
    }
});


// ---------- Dismiss a suggested account ----------

document.addEventListener("submit", async (e) => {
    const form = e.target.closest("form.dismiss-rec-form");

    if (!form) return;

    e.preventDefault();

    const button = form.querySelector("button");
    button.disabled = true;

    try {
        const response = await fetch(form.action, {
            method: "POST",
            headers: { "X-Requested-With": "fetch" }
        });

        // Logged out or server error: keep the card and tell the user
        if (!response.ok || response.redirected) {
            throw new Error("Dismiss failed");
        }

        // Works whether or not the card has the .rec class
        const card = form.closest(".rec") || form.closest(".card");
        const section = form.closest(".recommendations");

        card?.remove();

        // Remove the whole section once every suggestion is gone
        if (section && !section.querySelector(".rec")) {
            section.remove();
        }

    } catch (error) {
        console.error("Unable to dismiss suggestion:", error);
        showToast("Unable to dismiss. Please try again.", "error");
        button.disabled = false;
    }
});

// Light and dark mode
const themeToggle = document.getElementById("theme-toggle");
const themeLabel = document.getElementById("theme-label");

function applyTheme(theme) {
    const isDark = theme === "dark";

    document.documentElement.setAttribute("data-theme", theme);

    if (themeToggle && themeLabel) {
        themeLabel.textContent = isDark ? "Light mode" : "Dark mode";

        themeToggle.setAttribute("aria-pressed", String(isDark));

        const icon = themeToggle.querySelector("svg, i");

        if (icon) {
            const newIcon = document.createElement("i");

            newIcon.setAttribute("data-lucide", isDark ? "sun" : "moon");
            newIcon.setAttribute("aria-hidden", "true");

            icon.replaceWith(newIcon);
        }

        if (window.lucide) {
            lucide.createIcons();
        }
    }
}

// Load the user's saved theme
const savedTheme = localStorage.getItem("Bobcat Media-theme") || "light";
applyTheme(savedTheme);

// Switch between light and dark mode
if (themeToggle) {
    themeToggle.addEventListener("click", () => {
        const currentTheme = document.documentElement.getAttribute("data-theme");
        const newTheme = currentTheme === "dark" ? "light" : "dark";

        localStorage.setItem("Bobcat Media-theme", newTheme);
        applyTheme(newTheme);
    });
}

// Expand and collapse media descriptions
document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-toggle-description]");

    if (!button) return;

    const wrapper = button.closest(".description-wrap");

    const shortDescription = wrapper.querySelector("[data-description-short]");
    const fullDescription = wrapper.querySelector("[data-description-full]");

    if (!shortDescription || !fullDescription) return;

    const expanded = button.getAttribute("aria-expanded") === "true";

    shortDescription.hidden = !expanded;
    fullDescription.hidden = expanded;

    button.setAttribute("aria-expanded", String(!expanded));
    button.textContent = expanded ? "Read more" : "Show less";
});

// ---------- Toast Notifications ----------

function dismissToast(toast) {
    if (toast.classList.contains("removing")) return;

    toast.classList.add("removing");

    setTimeout(() => {
        toast.remove();
    }, 300);
}

// Initialize existing Flask toast notifications
document.querySelectorAll("#toast-container .toast").forEach(toast => {

    // Automatically dismiss after 4 seconds
    const timer = setTimeout(() => {
        dismissToast(toast);
    }, 4000);

    // Manual close button
    const closeButton = toast.querySelector(".toast-close");

    if (closeButton) {
        closeButton.addEventListener("click", () => {
            clearTimeout(timer);
            dismissToast(toast);
        });
    }
});

// ---------- Favorites API Autocomplete (edit_profile.html) ----------
document.querySelectorAll("[data-fav-search]").forEach((input) => {
  const slot = input.closest(".fav-slot");
  const hiddenId = slot.querySelector('input[type="hidden"]');
  const resultsBox = slot.querySelector(".fav-results");
  const type = input.dataset.mediaType;
  let timer;
  let version = 0;

  input.addEventListener("input", () => {
    clearTimeout(timer);
    version++;
    hiddenId.value = ""; // clear stale API ID if user edits text manually
    resultsBox.replaceChildren();
    resultsBox.hidden = true;

    const query = input.value.trim();
    if (query.length < 2) return;

    const currentVersion = version;
    timer = setTimeout(async () => {
      resultsBox.hidden = false;
      resultsBox.textContent = "Searching...";

      try {
        let endpoint;
        if (type === "game") {
          endpoint = `/api/games/search?q=${encodeURIComponent(query)}`;
        } else if (type === "book") {
          endpoint = `/api/books/search?q=${encodeURIComponent(query)}`;
        } else {
          endpoint = `/api/search?q=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}`;
        }

        const res = await fetch(endpoint);
        if (!res.ok) throw new Error("Search failed");
        const items = await res.json();

        if (currentVersion !== version) return;
        resultsBox.replaceChildren();

        if (!items.length) {
          resultsBox.textContent = "No results found.";
          return;
        }

        items.forEach((item) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "media-result";

          if (item.poster) {
            const img = document.createElement("img");
            img.src = item.poster;
            img.alt = item.title;
            btn.appendChild(img);
          }

          const info = document.createElement("div");
          info.className = "media-result-info";

          const strong = document.createElement("strong");
          strong.textContent = item.title;
          info.appendChild(strong);

          const meta = document.createElement("small");
          meta.textContent = item.release_date ? item.release_date.slice(0, 4) : "";
          info.appendChild(meta);

          btn.appendChild(info);
          btn.addEventListener("click", () => {
            input.value = item.title;
            hiddenId.value = item.id;
            resultsBox.replaceChildren();
            resultsBox.hidden = true;
          });

          resultsBox.appendChild(btn);
        });
      } catch (err) {
        if (currentVersion !== version) return;
        resultsBox.textContent = "Search unavailable.";
      }
    }, 350);
  });

  // Hide dropdown when clicking outside this slot
  document.addEventListener("click", (e) => {
    if (!slot.contains(e.target)) {
      resultsBox.hidden = true;
    }
  });
});

function showToast(message, category = "success") {
    const container = document.getElementById("toast-container");

    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${category}`;
    toast.setAttribute("role", "status");

    toast.innerHTML = `
        <div class="toast-icon">
            <i data-lucide="${category === "error" ? "alert-circle" : "check-circle"}"></i>
        </div>
        <div class="toast-content"></div>
        <button type="button" class="toast-close" aria-label="Dismiss notification">
            <i data-lucide="x"></i>
        </button>
        <div class="toast-progress"></div>
    `;

    toast.querySelector(".toast-content").textContent = message;

    container.appendChild(toast);

    if (window.lucide) {
        lucide.createIcons();
    }

    const timer = setTimeout(() => {
        dismissToast(toast);
    }, 4000);

    toast.querySelector(".toast-close").addEventListener("click", () => {
        clearTimeout(timer);
        dismissToast(toast);
    });
}

// ========================================
// GIPHY GIF REPLIES
// ========================================

const gifSearchTimers = new WeakMap();
const gifSearchVersions = new WeakMap();

// Search for GIFs using GIPHY
async function searchGifs(form, query = "") {
    const results = form.querySelector(".gif-results");
    const apiKey = window.GIPHY_API_KEY;

    const version = (gifSearchVersions.get(form) || 0) + 1;
    gifSearchVersions.set(form, version);

    if (!apiKey) {
        results.textContent = "GIPHY API key is missing.";
        return;
    }

    results.textContent = "Loading GIFs...";

    const endpoint = query
        ? "https://api.giphy.com/v1/gifs/search"
        : "https://api.giphy.com/v1/gifs/trending";

    const params = new URLSearchParams({
        api_key: apiKey,
        limit: "12",
        rating: "pg"
    });

    if (query) {
        params.set("q", query);
    }

    try {
        const response = await fetch(`${endpoint}?${params}`);

        if (!response.ok) {
            throw new Error("Unable to load GIFs");
        }

        const data = await response.json();

        // Ignore outdated search results
        if (gifSearchVersions.get(form) !== version) {
            return;
        }

        results.replaceChildren();

        if (!data.data || data.data.length === 0) {
            results.textContent = "No GIFs found.";
            return;
        }

        data.data.forEach(gif => {
            const gifUrl = gif.images?.fixed_height?.url;
            const previewUrl = gif.images?.fixed_width_small?.url;

            if (!gifUrl || !previewUrl) return;

            const button = document.createElement("button");
            button.type = "button";
            button.className = "gif-option";
            button.dataset.gifUrl = gifUrl;

            const img = document.createElement("img");
            img.src = previewUrl;
            img.alt = gif.title || "GIF";
            img.loading = "lazy";

            button.appendChild(img);
            results.appendChild(button);
        });

    } catch (error) {
        if (gifSearchVersions.get(form) === version) {
            results.textContent = "Unable to load GIFs. Try again.";
        }

        console.error("GIPHY error:", error);
    }
}


// Handle GIF picker buttons
document.addEventListener("click", function (event) {

    // Open or close GIF picker
    const toggle = event.target.closest(".gif-toggle");

    if (toggle) {
        const form = toggle.closest(".gif-reply-form");
        const picker = form.querySelector(".gif-picker");
        const search = form.querySelector(".gif-search");

        picker.hidden = !picker.hidden;

        toggle.setAttribute(
            "aria-expanded",
            String(!picker.hidden)
        );

        if (!picker.hidden) {
            search.focus();

            if (!form.querySelector(".gif-option")) {
                searchGifs(form, search.value.trim());
            }
        }

        return;
    }


    // Select a GIF
    const option = event.target.closest(".gif-option");

    if (option) {
        const form = option.closest(".gif-reply-form");

        const hiddenInput = form.querySelector(
            'input[name="gif_url"]'
        );

        const preview = form.querySelector(".gif-preview");
        const selectedGif = form.querySelector(".selected-gif");
        const picker = form.querySelector(".gif-picker");
        const toggle = form.querySelector(".gif-toggle");

        hiddenInput.value = option.dataset.gifUrl;
        selectedGif.src = option.dataset.gifUrl;

        preview.hidden = false;
        picker.hidden = true;

        toggle.setAttribute("aria-expanded", "false");

        return;
    }


    // Remove selected GIF
    const removeButton = event.target.closest(".remove-gif");

    if (removeButton) {
        const form = removeButton.closest(".gif-reply-form");

        form.querySelector('input[name="gif_url"]').value = "";

        form.querySelector(".selected-gif").removeAttribute("src");

        form.querySelector(".gif-preview").hidden = true;

        return;
    }

});


// Search GIFs while typing
document.addEventListener("input", function (event) {

    if (!event.target.matches(".gif-search")) return;

    const form = event.target.closest(".gif-reply-form");
    const query = event.target.value.trim();

    clearTimeout(gifSearchTimers.get(form));

    // Invalidate any previous search request
    gifSearchVersions.set(
        form,
        (gifSearchVersions.get(form) || 0) + 1
    );

    const timer = setTimeout(() => {
        searchGifs(form, query);
    }, 500);

    gifSearchTimers.set(form, timer);

});


// Prevent Enter in GIF search from submitting the reply
document.addEventListener("keydown", function (event) {
    if (
        event.target.matches(".gif-search") &&
        event.key === "Enter"
    ) {
        event.preventDefault();
    }
});


// Prevent empty replies
document.addEventListener("submit", function (event) {

    const form = event.target;

    if (!form.matches(".gif-reply-form")) return;

    const body = form.querySelector(
        'input[name="body"]'
    ).value.trim();

    const gifUrl = form.querySelector(
        'input[name="gif_url"]'
    ).value;

    if (!body && !gifUrl) {
        event.preventDefault();

        showToast(
            "Please enter a reply or select a GIF.",
            "error"
        );
    }

});

// ---------- Spoiler warnings ----------

document.addEventListener("click", (e) => {
    const button = e.target.closest(".spoiler-toggle");

    if (!button) return;

    const container = button.closest(".spoiler-container");
    const warning = container.querySelector(".spoiler-warning");
    const content = container.querySelector(".spoiler-content");

    const expanded = button.getAttribute("aria-expanded") === "true";

    warning.hidden = !expanded;
    content.hidden = expanded;

    button.setAttribute("aria-expanded", String(!expanded));

    button.textContent = expanded
        ? "Reveal review"
        : "Hide spoilers";
});

// ---------- Interactive star ratings ----------

function updateStarRating(container, previewRating = null) {
    const select = container.querySelector(".rating-select");
    const stars = container.querySelectorAll(".rating-star");
    const hint = container.querySelector(".rating-hint");

    const rating = Number(select.value) || 0;
    const disabled = select.disabled;

    const displayRating = disabled ? 0 : (previewRating ?? rating);

    stars.forEach(star => {
        const value = Number(star.dataset.rating);

        star.disabled = disabled;

        star.classList.toggle(
            "selected",
            value <= displayRating
        );

        star.setAttribute(
            "aria-pressed",
            String(!disabled && value === rating)
        );
    });

    if (disabled) {
        hint.textContent = "Rate when finished";
    } else if (displayRating) {
        hint.textContent = `${displayRating} out of 5 stars`;
    } else {
        hint.textContent = "Select a rating";
    }
}

// Select a rating
document.addEventListener("click", (e) => {
    const star = e.target.closest(".rating-star");

    if (!star || star.disabled) return;

    const container = star.closest(".star-rating-container");
    const select = container.querySelector(".rating-select");

    select.value = star.dataset.rating;

    select.dispatchEvent(
        new Event("change", { bubbles: true })
    );

    updateStarRating(container);
});

// Preview stars when hovering
document.addEventListener("mouseover", (e) => {
    const star = e.target.closest(".rating-star");

    if (!star || star.disabled) return;

    const container = star.closest(".star-rating-container");

    updateStarRating(container, Number(star.dataset.rating));
});

// Restore selected rating when mouse leaves
document.addEventListener("mouseout", (e) => {
    const star = e.target.closest(".rating-star");

    if (!star) return;

    const container = star.closest(".star-rating-container");

    updateStarRating(container);
});

// Synchronize stars with existing status controls
document.addEventListener("change", (e) => {
    if (!e.target.matches(
        'select[name="status"], select[name="rating"]'
    )) return;

    const form = e.target.closest("form");

    if (!form) return;

    requestAnimationFrame(() => {
        form.querySelectorAll(".star-rating-container")
            .forEach(container => updateStarRating(container));
    });
});

// Synchronize stars after resetting a form
document.addEventListener("reset", (e) => {
    requestAnimationFrame(() => {
        e.target.querySelectorAll(".star-rating-container")
            .forEach(container => updateStarRating(container));
    });
});

// Initialize existing star ratings
document.querySelectorAll(".star-rating-container")
    .forEach(container => updateStarRating(container));

// ---------- Local timestamps ----------
function convertLocalTimes(root = document) {
    root.querySelectorAll("time.local-time").forEach(element => {
        const date = new Date(element.getAttribute("datetime"));

        if (Number.isNaN(date.getTime())) return;

        const formatted = date.toLocaleString("en-US", {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true
        });

        if (element.textContent !== formatted) {
            element.textContent = formatted;
        }
    });
}

convertLocalTimes();

const localTimeObserver = new MutationObserver(() => {
    convertLocalTimes();
});

localTimeObserver.observe(document.body, {
    childList: true,
    subtree: true
});