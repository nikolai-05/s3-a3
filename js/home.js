import { onValue, ref } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { database, firebaseConfigured } from "./firebase.js";

const grid = document.querySelector("#album-grid");
const status = document.querySelector("#page-status");
const count = document.querySelector("#album-count");
const artistGrid = document.querySelector("#artist-feature-grid");
const artistStatus = document.querySelector("#artist-feature-status");
const artistCount = document.querySelector("#artist-feature-count");
const albumDialog = document.querySelector("#album-dialog");
const albumDetailContent = document.querySelector("#album-detail-content");
const closeAlbumDialogButton = document.querySelector("#close-album-dialog");

let albums = [];
let songs = [];
let songsLoaded = false;
let songsError = "";
let artistFeatures = {};
let artistFeaturesLoaded = false;
let artistFeaturesError = "";
let activeAlbum = null;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[character]);

const initials = (name) => {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "W";
};

const safeWebUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
};

const getRelationIds = (value) => {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  if (value && typeof value === "object") {
    return Object.keys(value).filter((id) => value[id]);
  }
  return [];
};

const getSongArtistIds = (song) => {
  const artistIds = getRelationIds(song.featured_artist_ids);
  const legacyArtistId = song.featured_artist_id;
  if (legacyArtistId && !artistIds.includes(String(legacyArtistId))) {
    artistIds.push(String(legacyArtistId));
  }
  return artistIds;
};

const compareSongOrder = (first, second, order = {}) => {
  const firstPosition = Number(order[first.id]);
  const secondPosition = Number(order[second.id]);
  const firstHasPosition = Number.isInteger(firstPosition) && firstPosition >= 0;
  const secondHasPosition = Number.isInteger(secondPosition) && secondPosition >= 0;

  if (firstHasPosition && secondHasPosition) {
    return firstPosition - secondPosition;
  }
  if (firstHasPosition !== secondHasPosition) {
    return firstHasPosition ? -1 : 1;
  }
  return 0;
};

const renderArtistFeatures = () => {
  const records = Object.values(artistFeatures)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  artistCount.textContent = `${records.length} ${records.length === 1 ? "ARTIST" : "ARTISTS"}`;
  if (artistFeaturesError) {
    artistStatus.textContent = `Unable to load featured artists: ${artistFeaturesError}`;
    artistStatus.classList.add("is-error");
    artistStatus.hidden = false;
    artistGrid.innerHTML = "";
    return;
  }

  artistStatus.classList.remove("is-error");
  artistStatus.hidden = records.length > 0;
  if (records.length === 0) {
    artistStatus.textContent = artistFeaturesLoaded
      ? "No featured artists have been added yet."
      : "Loading featured artists…";
  }

  artistGrid.innerHTML = records.map((artist, index) => {
    const image = safeWebUrl(String(artist.image ?? "").trim());
    const imageElement = image
      ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(artist.name)}" loading="lazy">`
      : "";
    const linkedAlbums = albums
      .filter((album) => songs.some((song) =>
        song.album_id === album.id && getSongArtistIds(song).includes(artist.id)
      ))
      .map((album) => album.name || "Untitled album");
    const albumText = linkedAlbums.length
      ? `Featured on ${linkedAlbums.map(escapeHtml).join(", ")}`
      : "No albums linked yet.";

    return `
      <article class="artist-card" style="animation-delay:${Math.min(index * 45, 450)}ms">
        <div class="album-art artist-card-art">
          <span class="art-placeholder" aria-hidden="true">${escapeHtml(initials(artist.name))}</span>
          ${imageElement}
        </div>
        <div class="artist-card-info">
          <h3>${escapeHtml(artist.name || "Untitled artist feature")}</h3>
          <p>${albumText}</p>
        </div>
      </article>`;
  }).join("");

  for (const image of artistGrid.querySelectorAll("img")) {
    image.addEventListener("error", () => image.remove(), { once: true });
  }
};

const renderAlbumDetails = (album) => {
  const image = safeWebUrl(String(album.image ?? "").trim());
  const artwork = image
    ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(album.name)} cover art">`
    : `<span class="album-detail-placeholder" aria-hidden="true">${escapeHtml(initials(album.name))}</span>`;
  const albumSongs = songs
    .filter((song) => song.album_id === album.id)
    .sort((first, second) => compareSongOrder(first, second, album.song_order || {}));
  const linkedArtistIds = [...new Set(albumSongs.flatMap(getSongArtistIds))];
  let artistFeatureDetails = "No artist features linked.";
  let songDetails = "No songs linked to this album.";

  if (songsError) {
    songDetails = `Unable to load songs: ${escapeHtml(songsError)}`;
  } else if (!songsLoaded) {
    songDetails = "Loading songs…";
  } else if (albumSongs.length > 0) {
    songDetails = `<ol class="album-song-list">${albumSongs.map((song) => {
      const artistNames = getSongArtistIds(song)
        .map((id) => artistFeatures[id]?.name)
        .filter(Boolean)
        .map(escapeHtml);
      return `<li>
        <span class="album-song-title">
          <span>${escapeHtml(song.name || "Untitled song")}</span>
          ${artistNames.length ? `<span class="album-song-feature">feat. ${artistNames.join(", ")}</span>` : ""}
        </span>
        <span class="album-song-meta">${escapeHtml(song.duration || "")}</span>
      </li>`;
    }).join("")}</ol>`;
  }

  if (linkedArtistIds.length > 0) {
    if (artistFeaturesError) {
      artistFeatureDetails = `Unable to load artist features: ${escapeHtml(artistFeaturesError)}`;
    } else if (!artistFeaturesLoaded) {
      artistFeatureDetails = "Loading artist features…";
    } else {
      artistFeatureDetails = linkedArtistIds.map((id) => {
        const artist = artistFeatures[id];
        if (!artist) {
          return `<li>Artist feature unavailable</li>`;
        }
        const artistImage = safeWebUrl(String(artist.image ?? "").trim());
        return `<li class="artist-feature-detail">
          ${artistImage ? `<img src="${escapeHtml(artistImage)}" alt="" loading="lazy">` : ""}
          <span>${escapeHtml(artist.name || "Untitled artist feature")}</span>
        </li>`;
      }).join("");
      artistFeatureDetails = `<ul class="artist-feature-list">${artistFeatureDetails}</ul>`;
    }
  }

  albumDetailContent.innerHTML = `
    <div class="album-detail-layout">
      <div class="album-detail-art">${artwork}</div>
      <div class="album-detail-copy">
        <p class="eyebrow">ALBUM DETAILS</p>
        <h2 id="album-dialog-title">${escapeHtml(album.name || "Untitled album")}</h2>
        <dl class="album-detail-meta">
          <div><dt>Release year</dt><dd>${escapeHtml(album.release_year || "—")}</dd></div>
          <div><dt>Type</dt><dd>${escapeHtml(album.type || "—")}</dd></div>
        </dl>
        <section class="album-detail-section">
          <h3>Description</h3>
          <p>${escapeHtml(album.description || "No description added yet.")}</p>
        </section>
        <section class="album-detail-section">
          <h3>Songs</h3>
          ${songDetails}
        </section>
        <section class="album-detail-section">
          <h3>Artist Features</h3>
          ${artistFeatureDetails}
        </section>
      </div>
    </div>`;
};

grid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-album-id]");
  if (!card) {
    return;
  }

  const album = albums.find((item) => item.id === card.dataset.albumId);
  if (!album) {
    return;
  }

  activeAlbum = album;
  renderAlbumDetails(album);
  albumDialog.showModal();
});

closeAlbumDialogButton.addEventListener("click", () => albumDialog.close());
albumDialog.addEventListener("click", (event) => {
  if (event.target === albumDialog) {
    albumDialog.close();
  }
});

if (!firebaseConfigured) {
  status.textContent = "Firebase is not configured yet. Add your project settings in js/firebase-config.js.";
  status.classList.add("is-error");
  artistStatus.textContent = "Firebase is not configured yet. Add your project settings in js/firebase-config.js.";
  artistStatus.classList.add("is-error");
} else {
  onValue(ref(database, "albums"), (snapshot) => {
    albums = Object.entries(snapshot.val() ?? {})
      .map(([id, album]) => ({ ...album, id: album.id || id }))
      .sort((a, b) => Number(a.release_year || 0) - Number(b.release_year || 0));

    count.textContent = `${albums.length} ${albums.length === 1 ? "RELEASE" : "RELEASES"}`;
    grid.innerHTML = albums.map((album, index) => {
      const image = safeWebUrl(String(album.image ?? "").trim());
      const imageElement = image
        ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(album.name)} cover art" loading="lazy">`
        : "";
      return `
        <button class="album-card" type="button" data-album-id="${escapeHtml(album.id)}" aria-haspopup="dialog" aria-label="View details for ${escapeHtml(album.name || "Untitled album")}" style="animation-delay:${Math.min(index * 45, 450)}ms">
          <div class="album-art">
            <span class="art-placeholder" aria-hidden="true">${escapeHtml(initials(album.name))}</span>
            ${imageElement}
            <span class="album-number">${String(index + 1).padStart(2, "0")}</span>
          </div>
          <div class="album-info">
            <div class="album-meta">
              <span>${escapeHtml(album.release_year || "—")}</span>
              <span>${escapeHtml(album.type || "Release")}</span>
            </div>
            <h3>${escapeHtml(album.name || "Untitled album")}</h3>
            <p class="album-description">${escapeHtml(album.description || "")}</p>
          </div>
        </button>`;
    }).join("");

    for (const image of grid.querySelectorAll("img")) {
      image.addEventListener("error", () => image.remove(), { once: true });
    }

    status.hidden = albums.length > 0;
    if (albums.length === 0) {
      status.textContent = "No albums have been added yet.";
    }
    renderArtistFeatures();
  }, (error) => {
    status.textContent = `Unable to load albums: ${error.message}`;
    status.classList.add("is-error");
  });

  onValue(ref(database, "songs"), (snapshot) => {
    songs = [];
    snapshot.forEach((songSnapshot) => {
      const song = songSnapshot.val();
      songs.push({ ...song, id: song.id || songSnapshot.key });
    });
    songsLoaded = true;
    songsError = "";
    renderArtistFeatures();
    if (activeAlbum && albumDialog.open) {
      renderAlbumDetails(activeAlbum);
    }
  }, (error) => {
    songsError = error.message;
    songsLoaded = true;
    if (activeAlbum && albumDialog.open) {
      renderAlbumDetails(activeAlbum);
    }
  });

  onValue(ref(database, "artists"), (snapshot) => {
    artistFeatures = Object.fromEntries(
      Object.entries(snapshot.val() ?? {}).map(([id, artist]) => [id, { ...artist, id: artist.id || id }])
    );
    artistFeaturesLoaded = true;
    artistFeaturesError = "";
    renderArtistFeatures();
    if (activeAlbum && albumDialog.open) {
      renderAlbumDetails(activeAlbum);
    }
  }, (error) => {
    artistFeaturesError = error.message;
    artistFeaturesLoaded = true;
    renderArtistFeatures();
    if (activeAlbum && albumDialog.open) {
      renderAlbumDetails(activeAlbum);
    }
  });
}
