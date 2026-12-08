export const INLINE_THEME_INIT = `<script>(function(){try{var s=localStorage.getItem("tp-theme");document.documentElement.dataset.theme=s==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();</script>`;

export const CLIENT_SCRIPT = `<script>(function(){
"use strict";

var root = document.documentElement;

/* ---------- Theme toggle ---------- */
var themeBtn = document.getElementById("tp-theme-toggle");
function syncThemeLabel() {
	if (!themeBtn) return;
	var next = root.dataset.theme === "light" ? "dark" : "light";
	themeBtn.setAttribute("aria-label", "Switch to " + next + " theme");
	themeBtn.setAttribute("title", "Switch to " + next + " theme");
}
syncThemeLabel();
if (themeBtn) {
	themeBtn.addEventListener("click", function () {
		var next = root.dataset.theme === "light" ? "dark" : "light";
		root.dataset.theme = next;
		try { localStorage.setItem("tp-theme", next); } catch (e) {}
		syncThemeLabel();
	});
}

/* ---------- Clipboard helper ---------- */
function copyText(text) {
	if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
		return navigator.clipboard.writeText(text);
	}
	return new Promise(function (resolve, reject) {
		try {
			var ta = document.createElement("textarea");
			ta.value = text;
			ta.setAttribute("readonly", "");
			ta.style.position = "fixed";
			ta.style.top = "-9999px";
			document.body.appendChild(ta);
			ta.select();
			var ok = document.execCommand("copy");
			document.body.removeChild(ta);
			if (ok) resolve(); else reject(new Error("copy failed"));
		} catch (err) {
			reject(err);
		}
	});
}

function getCopyPayload(btn) {
	if (btn.dataset.copy) return btn.dataset.copy;
	var block = btn.closest(".code-block");
	if (!block) return "";
	var lines = block.querySelectorAll(".lc");
	if (lines.length > 0) {
		var parts = [];
		for (var i = 0; i < lines.length; i++) {
			parts.push(lines[i].textContent || "");
		}
		return parts.join("\\n");
	}
	var code = block.querySelector("pre code");
	return code ? (code.textContent || "") : "";
}

document.addEventListener("click", function (ev) {
	var target = ev.target;
	if (!target || !target.closest) return;
	var btn = target.closest(".copy-btn, .quick-pill");
	if (!btn) return;
	var payload = getCopyPayload(btn);
	if (!payload) return;
	var label = btn.querySelector(".copy-label");
	if (btn._tpTimer) clearTimeout(btn._tpTimer);
	copyText(payload).then(function () {
		btn.classList.remove("is-failed");
		btn.classList.add("is-copied");
		if (label) label.textContent = "Copied";
		btn._tpTimer = setTimeout(function () {
			btn.classList.remove("is-copied");
			if (label) label.textContent = "Copy";
		}, 1800);
	}).catch(function () {
		btn.classList.add("is-failed");
		if (label) label.textContent = "Failed";
		btn._tpTimer = setTimeout(function () {
			btn.classList.remove("is-failed");
			if (label) label.textContent = "Copy";
		}, 1800);
	});
});

/* ---------- Mobile navigation drawer ---------- */
var menuBtn = document.getElementById("tp-menu-btn");
var backdrop = document.getElementById("tp-backdrop");
function setNavOpen(open) {
	root.classList.toggle("tp-nav-open", open);
	if (menuBtn) menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
}
if (menuBtn) {
	menuBtn.addEventListener("click", function () {
		setNavOpen(!root.classList.contains("tp-nav-open"));
	});
}
if (backdrop) {
	backdrop.addEventListener("click", function () { setNavOpen(false); });
}
var sidebar = document.querySelector(".sidebar");
if (sidebar) {
	sidebar.addEventListener("click", function (ev) {
		var link = ev.target && ev.target.closest ? ev.target.closest("a") : null;
		if (link) setNavOpen(false);
	});
}
window.addEventListener("resize", function () {
	if (window.innerWidth > 1040 && root.classList.contains("tp-nav-open")) {
		setNavOpen(false);
	}
});

/* ---------- Before / After hover inspector ---------- */
var inspector = document.querySelector(".inspector");
if (inspector) {
	var segBtns = inspector.querySelectorAll(".seg-btn[data-inspect]");
	for (var si = 0; si < segBtns.length; si++) {
		segBtns[si].addEventListener("click", function (ev) {
			var btn = ev.currentTarget;
			var mode = btn.getAttribute("data-inspect");
			if (!mode) return;
			inspector.classList.add("is-switched");
			inspector.setAttribute("data-state", mode);
			for (var j = 0; j < segBtns.length; j++) {
				segBtns[j].setAttribute("aria-pressed", segBtns[j] === btn ? "true" : "false");
			}
		});
	}
}

/* ---------- CLI explorer tabs ---------- */
var cliExplorer = document.querySelector(".cli-explorer");
if (cliExplorer) {
	var cliTabs = Array.prototype.slice.call(cliExplorer.querySelectorAll(".cli-tab[data-cli-tab]"));
	var cliPanels = Array.prototype.slice.call(cliExplorer.querySelectorAll(".cli-panel[data-cli-panel]"));

	function activateCliTab(tab, focusTab) {
		var id = tab.getAttribute("data-cli-tab");
		for (var i = 0; i < cliTabs.length; i++) {
			var active = cliTabs[i] === tab;
			cliTabs[i].setAttribute("aria-selected", active ? "true" : "false");
			cliTabs[i].setAttribute("tabindex", active ? "0" : "-1");
		}
		for (var p = 0; p < cliPanels.length; p++) {
			var match = cliPanels[p].getAttribute("data-cli-panel") === id;
			cliPanels[p].hidden = !match;
		}
		if (focusTab) tab.focus();
	}

	for (var ti = 0; ti < cliTabs.length; ti++) {
		cliTabs[ti].addEventListener("click", function (ev) {
			activateCliTab(ev.currentTarget, false);
		});
		cliTabs[ti].addEventListener("keydown", function (ev) {
			var idx = cliTabs.indexOf(ev.currentTarget);
			if (idx < 0) return;
			if (ev.key === "ArrowRight") {
				ev.preventDefault();
				activateCliTab(cliTabs[(idx + 1) % cliTabs.length], true);
			} else if (ev.key === "ArrowLeft") {
				ev.preventDefault();
				activateCliTab(cliTabs[(idx - 1 + cliTabs.length) % cliTabs.length], true);
			} else if (ev.key === "Home") {
				ev.preventDefault();
				activateCliTab(cliTabs[0], true);
			} else if (ev.key === "End") {
				ev.preventDefault();
				activateCliTab(cliTabs[cliTabs.length - 1], true);
			}
		});
	}
}

/* ---------- Right TOC scroll-spy ---------- */
var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc-list a[href^='#']"));
if (tocLinks.length > 0) {
	var headings = [];
	var linkById = Object.create(null);
	for (var h = 0; h < tocLinks.length; h++) {
		var href = tocLinks[h].getAttribute("href") || "";
		var hid = href.slice(1);
		var el = hid ? document.getElementById(hid) : null;
		if (el) {
			headings.push(el);
			linkById[hid] = tocLinks[h];
		}
	}
	var currentActiveId = "";
	function setActiveToc(id) {
		if (!id || id === currentActiveId) return;
		currentActiveId = id;
		for (var k = 0; k < tocLinks.length; k++) {
			tocLinks[k].classList.toggle("is-active", tocLinks[k] === linkById[id]);
		}
	}
	function updateTocFromScroll() {
		if (headings.length === 0) return;
		var y = window.scrollY + 112;
		var active = headings[0].id;
		for (var i = 0; i < headings.length; i++) {
			if (headings[i].offsetTop <= y) {
				active = headings[i].id;
			} else {
				break;
			}
		}
		if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24) {
			active = headings[headings.length - 1].id;
		}
		setActiveToc(active);
	}
	var scrollTick = false;
	window.addEventListener("scroll", function () {
		if (scrollTick) return;
		scrollTick = true;
		requestAnimationFrame(function () {
			scrollTick = false;
			updateTocFromScroll();
		});
	}, { passive: true });
	updateTocFromScroll();
}

/* ---------- Search dialog (Cmd+K / Ctrl+K / /) ---------- */
var searchTrigger = document.getElementById("tp-search-trigger");
var searchKbd = document.getElementById("tp-search-kbd");
var searchModal = document.getElementById("tp-search-modal");
var searchInput = document.getElementById("tp-search-input");
var searchResults = document.getElementById("tp-search-results");
var searchEmpty = document.getElementById("tp-search-empty");
var searchClose = document.getElementById("tp-search-close");
var searchDataEl = document.getElementById("tp-search-data");

if (searchKbd) {
	var isApple = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
	searchKbd.textContent = isApple ? "\\u2318K" : "Ctrl K";
}

var searchIndex = [];
if (searchDataEl) {
	try {
		searchIndex = JSON.parse(searchDataEl.textContent || "[]");
	} catch (e) {
		searchIndex = [];
	}
}

var activeResultIdx = -1;
var lastFocus = null;

function openSearch() {
	if (!searchModal || !searchInput) return;
	lastFocus = document.activeElement;
	setNavOpen(false);
	searchModal.hidden = false;
	document.body.style.overflow = "hidden";
	searchInput.focus();
	searchInput.select();
	renderSearch(searchInput.value);
}

function closeSearch() {
	if (!searchModal || searchModal.hidden) return;
	searchModal.hidden = true;
	document.body.style.overflow = "";
	if (lastFocus && typeof lastFocus.focus === "function") {
		lastFocus.focus();
	}
}

function appendHighlighted(parent, text, terms) {
	if (!text) return;
	if (terms.length === 0) {
		parent.appendChild(document.createTextNode(text));
		return;
	}
	var lower = text.toLowerCase();
	var ranges = [];
	for (var i = 0; i < terms.length; i++) {
		var t = terms[i];
		if (!t) continue;
		var pos = 0;
		while (pos < lower.length) {
			var found = lower.indexOf(t, pos);
			if (found < 0) break;
			ranges.push([found, found + t.length]);
			pos = found + t.length;
		}
	}
	if (ranges.length === 0) {
		parent.appendChild(document.createTextNode(text));
		return;
	}
	ranges.sort(function (a, b) { return a[0] - b[0]; });
	var merged = [ranges[0]];
	for (var r = 1; r < ranges.length; r++) {
		var prev = merged[merged.length - 1];
		if (ranges[r][0] <= prev[1]) {
			if (ranges[r][1] > prev[1]) prev[1] = ranges[r][1];
		} else {
			merged.push(ranges[r]);
		}
	}
	var cursor = 0;
	for (var m = 0; m < merged.length; m++) {
		var start = merged[m][0];
		var end = merged[m][1];
		if (start > cursor) {
			parent.appendChild(document.createTextNode(text.slice(cursor, start)));
		}
		var mark = document.createElement("mark");
		mark.textContent = text.slice(start, end);
		parent.appendChild(mark);
		cursor = end;
	}
	if (cursor < text.length) {
		parent.appendChild(document.createTextNode(text.slice(cursor)));
	}
}

function scoreEntry(entry, terms, fullQuery) {
	var heading = (entry.heading || "").toLowerCase();
	var parent = (entry.parentHeading || "").toLowerCase();
	var page = (entry.pageTitle || "").toLowerCase();
	var section = (entry.sectionLabel || "").toLowerCase();
	var snippet = (entry.snippet || "").toLowerCase();
	var haystack = heading + " " + parent + " " + page + " " + section + " " + snippet;
	for (var i = 0; i < terms.length; i++) {
		if (haystack.indexOf(terms[i]) < 0) return 0;
	}
	var score = 1;
	if (heading === fullQuery) score += 120;
	else if (heading.indexOf(fullQuery) === 0) score += 80;
	else if (heading.indexOf(fullQuery) >= 0) score += 50;
	for (var j = 0; j < terms.length; j++) {
		var term = terms[j];
		if (heading.indexOf(term) >= 0) score += 28;
		if (parent.indexOf(term) >= 0) score += 14;
		if (page.indexOf(term) >= 0) score += 12;
		if (snippet.indexOf(term) >= 0) score += 6;
	}
	return score;
}

function setSelectedResult(idx) {
	if (!searchResults) return;
	var links = searchResults.querySelectorAll("a");
	if (links.length === 0) {
		activeResultIdx = -1;
		return;
	}
	activeResultIdx = Math.max(0, Math.min(idx, links.length - 1));
	for (var i = 0; i < links.length; i++) {
		var sel = i === activeResultIdx;
		links[i].setAttribute("aria-selected", sel ? "true" : "false");
		if (sel) links[i].scrollIntoView({ block: "nearest" });
	}
}

function renderSearch(rawQuery) {
	if (!searchResults || !searchEmpty) return;
	var query = (rawQuery || "").trim().toLowerCase();
	var terms = query ? query.split(/\\s+/).filter(Boolean) : [];
	var matches = [];

	if (terms.length === 0) {
		for (var i = 0; i < searchIndex.length && matches.length < 8; i++) {
			var e = searchIndex[i];
			if (!e.parentHeading) matches.push({ entry: e, score: 1 });
		}
	} else {
		for (var j = 0; j < searchIndex.length; j++) {
			var sc = scoreEntry(searchIndex[j], terms, query);
			if (sc > 0) matches.push({ entry: searchIndex[j], score: sc });
		}
		matches.sort(function (a, b) { return b.score - a.score; });
		if (matches.length > 14) matches = matches.slice(0, 14);
	}

	searchResults.textContent = "";
	if (matches.length === 0) {
		searchEmpty.hidden = false;
		searchEmpty.textContent = "";
		searchEmpty.appendChild(document.createTextNode("No docs matched "));
		var strong = document.createElement("strong");
		strong.textContent = rawQuery.trim();
		searchEmpty.appendChild(strong);
		searchEmpty.appendChild(document.createTextNode("."));
		activeResultIdx = -1;
		return;
	}

	searchEmpty.hidden = true;
	for (var m = 0; m < matches.length; m++) {
		var item = matches[m].entry;
		var li = document.createElement("li");
		li.className = "search-result";
		var a = document.createElement("a");
		a.href = item.href;
		a.setAttribute("aria-selected", m === 0 ? "true" : "false");
		a.addEventListener("click", function () { closeSearch(); });

		var crumb = document.createElement("span");
		crumb.className = "sr-crumb";
		var crumbText = item.parentHeading
			? item.pageTitle + " / " + item.parentHeading
			: item.sectionLabel + " / " + item.pageTitle;
		crumb.textContent = crumbText;

		var title = document.createElement("span");
		title.className = "sr-title";
		appendHighlighted(title, item.heading, terms);

		var snippet = document.createElement("span");
		snippet.className = "sr-snippet";
		appendHighlighted(snippet, item.snippet, terms);

		a.appendChild(crumb);
		a.appendChild(title);
		a.appendChild(snippet);
		li.appendChild(a);
		searchResults.appendChild(li);
	}
	activeResultIdx = 0;
}

if (searchTrigger) searchTrigger.addEventListener("click", openSearch);
if (searchClose) searchClose.addEventListener("click", closeSearch);
if (searchModal) {
	searchModal.addEventListener("click", function (ev) {
		if (ev.target === searchModal) closeSearch();
	});
}
if (searchInput) {
	searchInput.addEventListener("input", function () {
		renderSearch(searchInput.value);
	});
	searchInput.addEventListener("keydown", function (ev) {
		if (ev.key === "ArrowDown") {
			ev.preventDefault();
			setSelectedResult(activeResultIdx + 1);
		} else if (ev.key === "ArrowUp") {
			ev.preventDefault();
			setSelectedResult(activeResultIdx - 1);
		} else if (ev.key === "Enter") {
			var links = searchResults ? searchResults.querySelectorAll("a") : [];
			if (activeResultIdx >= 0 && links[activeResultIdx]) {
				ev.preventDefault();
				links[activeResultIdx].click();
			}
		}
	});
}

document.addEventListener("keydown", function (ev) {
	if (ev.key === "Escape") {
		if (searchModal && !searchModal.hidden) {
			ev.preventDefault();
			closeSearch();
		} else if (root.classList.contains("tp-nav-open")) {
			ev.preventDefault();
			setNavOpen(false);
		}
		return;
	}
	if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
		ev.preventDefault();
		if (searchModal && !searchModal.hidden) closeSearch(); else openSearch();
		return;
	}
	if (ev.key === "/" && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
		var el = document.activeElement;
		var tag = el ? el.tagName : "";
		if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !(el && el.isContentEditable)) {
			ev.preventDefault();
			openSearch();
		}
	}
});
})();</script>`;
