const postDialog = document.getElementById("post-dialog");
if (postDialog) {
  document.getElementById("open-post").addEventListener("click", () => {
    postDialog.showModal();
    postDialog.querySelector("input[name=title]").focus();
  });
  document.getElementById("close-post").addEventListener("click", () => postDialog.close());
  postDialog.addEventListener("click", (e) => { if (e.target === postDialog) postDialog.close(); });
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("button.like");
  if (!btn) return;
  btn.disabled = true;
  try {
    const res = await fetch(`/post/${btn.dataset.id}/like`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      btn.classList.toggle("on", data.liked);
      btn.querySelector("span").textContent = data.count;
    }
  } finally {
    btn.disabled = false;
  }
});