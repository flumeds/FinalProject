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
      const res = await fetch(`/post/${likeBtn.dataset.id}/like`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        likeBtn.classList.toggle("on", data.liked);
        likeBtn.querySelector("span").textContent = data.count;
      }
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

// Movie API
// TMDB movie and TV show search
const mediaType = document.getElementById("media-type");
const mediaTitle = document.getElementById("media-title");
const mediaResults = document.getElementById("media-results");
const mediaPreview = document.getElementById("media-preview");
const tmdbId = document.getElementById("tmdb-id");
const rawgId = document.getElementById("rawg-id");

if (mediaType && mediaTitle && mediaResults && mediaPreview && tmdbId && rawgId) {
  let searchTimer;
  let searchVersion = 0;

  // Clear previous search results
  function clearResults() {
    mediaResults.replaceChildren();
    mediaResults.hidden = true;
  }

  // Clear the selected movie preview
  function clearPreview() {
    mediaPreview.replaceChildren();
    mediaPreview.hidden = true;
    tmdbId.value = "";
    rawgId.value = "";
  }

  // Check if the selected type supports TMDB
  function supportsSearch() {
    return mediaType.value === "movie" ||
           mediaType.value === "show" ||
           mediaType.value === "game";
}
  

  // Reset search when media type changes
  mediaType.addEventListener("change", () => {
    clearTimeout(searchTimer);
    searchVersion++;
    clearResults();
    clearPreview();
    mediaTitle.value = "";

    mediaTitle.placeholder = supportsSearch()
      mediaTitle.placeholder = mediaType.value === "game"
        ? "Search for a video game..."
        : supportsSearch()
            ? "Search for a movie or TV show..."
            : "Enter title...";
  });

  // Search while the user types
  mediaTitle.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchVersion++;

    clearResults();
    clearPreview();

    const query = mediaTitle.value.trim();

    if (!supportsSearch() || query.length < 2) {
      return;
    }

    const version = searchVersion;
    const type = mediaType.value;

    // Wait before sending an API request
    searchTimer = setTimeout(() => {
      searchMedia(query, type, version);
    }, 400);
  });

  // Request results from the Flask backend
  async function searchMedia(query, type, version) {
    mediaResults.hidden = false;
    mediaResults.textContent = "Searching...";

    try {
      const endpoint = type === "game"
        ? `/api/games/search?q=${encodeURIComponent(query)}`
        : `/api/search?q=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}`;

      const response = await fetch(endpoint);

      if (!response.ok) {
        throw new Error("Search failed");
      }

      const results = await response.json();

      // Ignore outdated search responses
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

        // Movie poster
        if (item.poster) {
          const poster = document.createElement("img");
          poster.src = item.poster;
          poster.alt = item.title;
          result.appendChild(poster);
        }

        // Movie information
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
        result.appendChild(info);

        // Select a movie or show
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

  // Display the selected movie or TV show
  function selectMedia(item) {
    clearTimeout(searchTimer);
    searchVersion++;

    mediaTitle.value = item.title;

    clearResults();
    clearPreview();

    // Store the selected API ID
    if (item.type === "game") {
        rawgId.value = item.id;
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
      ? `Released: ${item.release_date}`
      : "Release date unavailable";

    const description = document.createElement("p");
    description.textContent = item.type === "game"
      ? `Platforms: ${item.platforms || "Unknown"}`
      : item.description || "No description available.";

    info.appendChild(title);
    info.appendChild(release);
    info.appendChild(description);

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

    // Check whether a user is interacting with a post
    function isInteracting(post) {
        return (
            post.contains(document.activeElement) ||
            post.querySelector(".edit-form:not([hidden])") ||
            post.querySelector(".menu.open") ||
            post.querySelector(".like:disabled") ||
            post.querySelector(".reply-form input")?.value.trim()
        );
    }

    // Automatically retrieve updated posts
    async function updateFeed() {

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
            temporary.innerHTML = html;

            const incomingPosts = temporary.querySelectorAll(
                "[data-post-id]"
            );

            const existingPosts = new Map();

            liveFeed.querySelectorAll("[data-post-id]").forEach(post => {
                existingPosts.set(post.dataset.postId, post);
            });

            const incomingIds = new Set();

            incomingPosts.forEach(newPost => {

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

                    // Replace only if the content changed
                    if (oldPost.outerHTML !== newPost.outerHTML) {
                        oldPost.replaceWith(newPost);
                    }

                } else {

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
            if (incomingPosts.length > 0) {
                liveFeed.querySelectorAll(":scope > p.muted")
                    .forEach(message => message.remove());
            } else if (!liveFeed.querySelector("[data-post-id]")) {
                liveFeed.innerHTML = html;
            }

        } catch (error) {
            console.error("Unable to update feed:", error);
        } finally {
            updatingFeed = false;
        }
    }

    // Check for updates every 5 seconds
    setInterval(updateFeed, 5000);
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
    setInterval(refreshNotifBadge, 15000);
}