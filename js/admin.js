import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  onValue,
  push,
  ref,
  remove,
  set,
  update
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { auth, database, firebaseConfigured } from "./firebase.js";

const entities = {
  albums: {
    label: "Album",
    pluralLabel: "Albums",
    countId: "albums-total",
    fields: [
      { key: "name", label: "Name", required: true },
      { key: "release_year", label: "Release year", type: "number", required: true },
      { key: "image", label: "Image URL", type: "url", wide: true, placeholder: "https://example.com/album-cover.jpg" },
      { key: "description", label: "Description", type: "textarea", wide: true },
      { key: "type", label: "Type", required: true, placeholder: "Album, Mixtape, EP…" },
      { key: "song_ids", label: "Songs", relation: "songs", multiple: true, wide: true, emptyText: "Add songs in the Songs tab first." }
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "release_year", label: "Year" },
      { key: "type", label: "Type" },
      { key: "song_ids", label: "Songs", relatedList: { collection: "songs", foreignKey: "album_id", includeFeaturedArtist: true, orderField: "song_order" } }
    ]
  },
  songs: {
    label: "Song",
    pluralLabel: "Songs",
    countId: "songs-total",
    fields: [
      { key: "name", label: "Name", required: true },
      { key: "duration", label: "Duration", placeholder: "e.g. 3:45" },
      { key: "album_id", label: "Album", relation: "albums", wide: true },
      { key: "featured_artist_ids", label: "Featured Artists", relation: "artists", multiple: true, wide: true, emptyText: "Add artist features in the Artist Features tab first." }
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "album_id", label: "Album", relation: "albums" },
      { key: "featured_artist_ids", label: "Featured Artists", relatedSelection: { collection: "artists" } }
    ]
  },
  artists: {
    label: "Artist feature",
    pluralLabel: "Artist Features",
    countId: "artist-features-total",
    fields: [
      { key: "name", label: "Name", required: true },
      { key: "image", label: "Image URL", type: "url", wide: true, placeholder: "https://example.com/artist.jpg" }
    ],
    columns: [
      { key: "name", label: "Name" }
    ]
  }
};

const state = { albums: {}, songs: {}, artists: {} };
let activeEntity = "albums";
let editingId = null;
let recordsLoaded = false;
let albumSongOrder = [];

const dashboard = document.querySelector("#dashboard");
const signedOutMessage = document.querySelector("#signed-out-message");
const status = document.querySelector("#admin-status");
const signOutButton = document.querySelector("#sign-out-button");
const starterSection = document.querySelector("#starter-section");
const seedButton = document.querySelector("#seed-albums-button");
const tabs = [...document.querySelectorAll(".tab-button")];
const title = document.querySelector("#manager-title");
const addButton = document.querySelector("#add-record-button");
const formPanel = document.querySelector("#record-form-panel");
const recordForm = document.querySelector("#record-form");
const formTitle = document.querySelector("#record-form-title");
const cancelButton = document.querySelector("#cancel-form-button");
const tableHead = document.querySelector("#table-head");
const tableBody = document.querySelector("#table-body");
const emptyState = document.querySelector("#manager-empty");

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[character]);

const safeWebUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
};

const showStatus = (message, kind = "") => {
  status.textContent = message;
  status.className = `notice${kind ? ` is-${kind}` : ""}`;
  status.hidden = !message;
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

const getAlbumSongIds = (album) => {
  if (!album.id) {
    return [];
  }
  return Object.values(state.songs)
    .filter((song) => song.album_id === album.id)
    .sort((first, second) => compareSongOrder(first, second, album.song_order || {}))
    .map((song) => song.id);
};

const displayValue = (column, record) => {
  if (column.relatedList) {
    const relatedRecords = Object.values(state[column.relatedList.collection])
      .filter((item) => item[column.relatedList.foreignKey] === record.id)
      .sort((first, second) => compareSongOrder(first, second, record[column.relatedList.orderField] || {}))
      .map((item) => {
        const name = escapeHtml(item.name || "Untitled song");
        const artistNames = column.relatedList.includeFeaturedArtist
          ? getSongArtistIds(item).map((id) => state.artists[id]?.name).filter(Boolean).map(escapeHtml)
          : [];
        return artistNames.length
          ? `${name} <span class="muted">feat. ${artistNames.join(", ")}</span>`
          : name;
      });
    return relatedRecords.length ? relatedRecords.join("<br>") : "—";
  }

  if (column.relatedSelection) {
    const artistIds = column.key === "featured_artist_ids"
      ? getSongArtistIds(record)
      : getRelationIds(record[column.key]);
    const names = artistIds
      .map((id) => state[column.relatedSelection.collection][id]?.name)
      .filter(Boolean)
      .map(escapeHtml);
    return names.length ? names.join("<br>") : "—";
  }

  const value = record[column.key];
  if (column.relation) {
    return escapeHtml(state[column.relation][value]?.name || (value ? "Missing record" : "—"));
  }
  return escapeHtml(value || "—");
};

const renderTable = () => {
  const definition = entities[activeEntity];
  const records = Object.values(state[activeEntity]);
  title.textContent = definition.pluralLabel;
  addButton.innerHTML = `Add ${definition.label.toLowerCase()} <span aria-hidden="true">+</span>`;
  document.querySelector("#manager-eyebrow").textContent = `YOUR ${definition.pluralLabel.toUpperCase()}`;
  document.querySelector(`#${definition.countId}`).textContent = records.length;
  starterSection.hidden = !(activeEntity === "albums" && recordsLoaded && records.length === 0);

  tableHead.innerHTML = `<tr>${definition.columns.map((column) => `<th scope="col">${escapeHtml(column.label)}</th>`).join("")}<th scope="col"><span class="visually-hidden">Actions</span></th></tr>`;
  tableBody.innerHTML = records.map((record) => `
    <tr>
      ${definition.columns.map((column) => `<td>${displayValue(column, record)}</td>`).join("")}
      <td>
        <div class="row-actions">
          <button class="text-button" data-action="edit" data-id="${escapeHtml(record.id)}" type="button">Edit</button>
          <button class="text-button delete-button" data-action="delete" data-id="${escapeHtml(record.id)}" type="button">Delete</button>
        </div>
      </td>
    </tr>`).join("");
  emptyState.hidden = records.length > 0;
}

const relationOptions = (field, selectedValue = "") => {
  const records = Object.values(state[field.relation]);
  if (field.multiple) {
    const selectedIds = new Set(getRelationIds(selectedValue));
    if (records.length === 0) {
    return `<p class="relation-empty">${escapeHtml(field.emptyText || "Add related records first.")}</p>`;
    }
    return `<div class="relation-options" role="group" aria-labelledby="label-${field.key}">
      ${records.map((record) => {
        const id = `field-${field.key}-${record.id}`;
        return `<label class="relation-checkbox" for="${escapeHtml(id)}">
          <input id="${escapeHtml(id)}" name="${field.key}" type="checkbox" value="${escapeHtml(record.id)}" ${selectedIds.has(record.id) ? "checked" : ""}>
          <span>${escapeHtml(record.name)}</span>
        </label>`;
      }).join("")}
    </div>`;
  }
  const options = records.map((record) => `
    <option value="${escapeHtml(record.id)}" ${record.id === selectedValue ? "selected" : ""}>${escapeHtml(record.name)}</option>`
  ).join("");
  const optionalLabel = field.required ? "Choose an option" : "None";
  return `<select id="field-${field.key}" name="${field.key}" ${field.required ? "required" : ""}>
    <option value="">${optionalLabel}</option>${options}
  </select>`;
};

const renderSongOrderEditor = () => {
  const editor = recordForm.querySelector("#song-order-editor");
  if (!editor) {
    return;
  }

  const selectedIds = [...recordForm.querySelectorAll('input[name="song_ids"]:checked')]
    .map((input) => input.value);
  const selectedIdSet = new Set(selectedIds);
  albumSongOrder = albumSongOrder.filter((id) => selectedIdSet.has(id));
  for (const id of selectedIds) {
    if (!albumSongOrder.includes(id)) {
      albumSongOrder.push(id);
    }
  }

  if (albumSongOrder.length === 0) {
    editor.innerHTML = `
      <div class="track-order-heading">
        <h4>Track order</h4>
        <p>Select songs above, then arrange their order here.</p>
      </div>`;
    return;
  }

  editor.innerHTML = `
    <div class="track-order-heading">
      <h4>Track order</h4>
      <p>Use the arrows to arrange the album tracklist.</p>
    </div>
    <ol class="track-order-list">
      ${albumSongOrder.map((id, index) => {
        const songName = state.songs[id]?.name || "Untitled song";
        const escapedId = escapeHtml(id);
        const escapedName = escapeHtml(songName);
        return `<li>
          <span class="track-order-name"><span class="track-order-number">${index + 1}</span>${escapedName}</span>
          <span class="track-order-actions">
            <button class="text-button" type="button" data-song-move="up" data-song-id="${escapedId}" aria-label="Move ${escapedName} up" ${index === 0 ? "disabled" : ""}>↑</button>
            <button class="text-button" type="button" data-song-move="down" data-song-id="${escapedId}" aria-label="Move ${escapedName} down" ${index === albumSongOrder.length - 1 ? "disabled" : ""}>↓</button>
          </span>
        </li>`;
      }).join("")}
    </ol>`;
};

const renderForm = (record = {}) => {
  const definition = entities[activeEntity];
  albumSongOrder = activeEntity === "albums" ? getAlbumSongIds(record) : [];
  recordForm.innerHTML = definition.fields.map((field) => {
    const value = field.key === "song_ids"
      ? albumSongOrder
      : field.key === "featured_artist_ids"
        ? getSongArtistIds(record)
      : record[field.key] ?? "";
    const input = field.relation
      ? relationOptions(field, value)
      : field.type === "textarea"
        ? `<textarea id="field-${field.key}" name="${field.key}" ${field.required ? "required" : ""} placeholder="${escapeHtml(field.placeholder || "")}">${escapeHtml(value)}</textarea>`
        : `<input id="field-${field.key}" name="${field.key}" type="${field.type || "text"}" value="${escapeHtml(value)}" ${field.required ? "required" : ""} placeholder="${escapeHtml(field.placeholder || "")}" ${field.type === "number" ? 'min="0" step="1"' : ""}>`;
    return `<div class="field-group${field.wide ? " field-full" : ""}">
      <label id="label-${field.key}" for="field-${field.key}">${escapeHtml(field.label)}${field.required ? " *" : ""}</label>
      ${input}
    </div>`;
  }).join("") + `
    ${activeEntity === "albums" ? '<div id="song-order-editor" class="track-order-editor field-full"></div>' : ""}
    <p class="form-status" id="record-form-status" role="status" aria-live="polite"></p>
    <div class="form-actions">
      <button class="button button-secondary" type="button" id="form-cancel">Cancel</button>
      <button class="button button-primary" type="submit">${editingId ? "Save changes" : `Add ${definition.label.toLowerCase()}`}</button>
    </div>`;
  formPanel.hidden = false;
  formTitle.textContent = `${editingId ? "Edit" : "Add"} ${definition.label.toLowerCase()}`;
  document.querySelector("#form-cancel").addEventListener("click", closeForm);
  renderSongOrderEditor();
  recordForm.querySelector("input, select, textarea")?.focus();
};

function closeForm() {
  formPanel.hidden = true;
  editingId = null;
  recordForm.reset();
}

const collectFormData = () => {
  const formData = new FormData(recordForm);
  const record = {};
  for (const field of entities[activeEntity].fields) {
    if (field.multiple) {
      const selectedIds = formData.getAll(field.key).map(String);
      if (selectedIds.length > 0) {
        record[field.key] = Object.fromEntries(selectedIds.map((id) => [id, true]));
      }
      continue;
    }

    const value = String(formData.get(field.key) ?? "").trim();
    if (value !== "") {
      if (field.type === "url" && !safeWebUrl(value)) {
        throw new Error(`${field.label} must be an HTTP or HTTPS URL.`);
      }
      record[field.key] = field.type === "number" ? Number(value) : value;
    }
  }
  return record;
};

recordForm.addEventListener("change", (event) => {
  if (activeEntity === "albums" && event.target.name === "song_ids") {
    renderSongOrderEditor();
  }
});

recordForm.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-song-move]");
  if (!button) {
    return;
  }

  const index = albumSongOrder.indexOf(button.dataset.songId);
  const offset = button.dataset.songMove === "up" ? -1 : 1;
  const targetIndex = index + offset;
  if (index < 0 || targetIndex < 0 || targetIndex >= albumSongOrder.length) {
    return;
  }

  [albumSongOrder[index], albumSongOrder[targetIndex]] = [albumSongOrder[targetIndex], albumSongOrder[index]];
  renderSongOrderEditor();
});

const deleteRecord = async (id) => {
  const linkedSongs = activeEntity === "albums"
    ? Object.values(state.songs).filter((song) => song.album_id === id)
    : activeEntity === "artists"
      ? Object.values(state.songs).filter((song) => getSongArtistIds(song).includes(id))
      : [];
  if (linkedSongs.length > 0) {
    showStatus(`This ${entities[activeEntity].label.toLowerCase()} is linked to ${linkedSongs.length} song${linkedSongs.length === 1 ? "" : "s"}. Remove or update those links first.`, "error");
    return;
  }

  const record = state[activeEntity][id];
  if (!record || !window.confirm(`Delete "${record.name}"? This cannot be undone.`)) {
    return;
  }

  try {
    await remove(ref(database, `${activeEntity}/${id}`));
    showStatus(`${entities[activeEntity].label} deleted.`, "success");
  } catch (error) {
    showStatus(`Unable to delete ${entities[activeEntity].label.toLowerCase()}: ${error.message}`, "error");
  }
};

const loadData = () => {
  for (const entity of Object.keys(entities)) {
    onValue(ref(database, entity), (snapshot) => {
      const records = [];
      snapshot.forEach((recordSnapshot) => {
        const record = recordSnapshot.val();
        records.push([recordSnapshot.key, { ...record, id: record.id || recordSnapshot.key }]);
      });
      state[entity] = Object.fromEntries(records);
      if (entity === "albums") {
        recordsLoaded = true;
      }
      if (status.classList.contains("is-error")) {
        showStatus("");
      }
      renderTable();
    }, (error) => {
      showStatus(`Unable to load ${entity}: ${error.message}`, "error");
    });
  }
};

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    activeEntity = tab.dataset.entity;
    editingId = null;
    closeForm();
    tabs.forEach((item) => {
      const isActive = item === tab;
      item.classList.toggle("is-active", isActive);
      item.setAttribute("aria-selected", String(isActive));
    });
    renderTable();
  });
});

addButton.addEventListener("click", () => {
  editingId = null;
  renderForm();
});

cancelButton.addEventListener("click", closeForm);

recordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = recordForm.querySelector('button[type="submit"]');
  const formStatus = document.querySelector("#record-form-status");
  submitButton.disabled = true;
  formStatus.textContent = "";

  try {
    const record = collectFormData();
    const wasEditing = Boolean(editingId);
    const selectedSongIds = activeEntity === "albums" ? getRelationIds(record.song_ids) : [];
    delete record.song_ids;
    if (activeEntity === "albums" && selectedSongIds.length > 0) {
      const selectedSongIdSet = new Set(selectedSongIds);
      const orderedSongIds = albumSongOrder.filter((id) => selectedSongIdSet.has(id));
      for (const id of selectedSongIds) {
        if (!orderedSongIds.includes(id)) {
          orderedSongIds.push(id);
        }
      }
      record.song_order = Object.fromEntries(orderedSongIds.map((id, index) => [id, index]));
    }
    const recordId = editingId || push(ref(database, activeEntity)).key;
    if (!recordId) {
      throw new Error("Could not create a database record ID.");
    }
    if (activeEntity === "albums") {
      const updates = { [`albums/${recordId}`]: { ...record, id: recordId } };
      const selectedSongIdSet = new Set(selectedSongIds);
      for (const song of Object.values(state.songs)) {
        if (song.album_id === recordId && !selectedSongIdSet.has(song.id)) {
          updates[`songs/${song.id}/album_id`] = null;
        }
      }
      for (const songId of selectedSongIds) {
        updates[`songs/${songId}/album_id`] = recordId;
      }
      await update(ref(database), updates);
    } else {
      await set(ref(database, `${activeEntity}/${recordId}`), { ...record, id: recordId });
    }
    closeForm();
    showStatus(`${entities[activeEntity].label} ${wasEditing ? "updated" : "added"}.`, "success");
  } catch (error) {
    formStatus.textContent = `Unable to save: ${error.message}`;
    submitButton.disabled = false;
  }
});

tableBody.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const { action, id } = button.dataset;
  if (action === "edit") {
    editingId = id;
    renderForm(state[activeEntity][id]);
  } else if (action === "delete") {
    void deleteRecord(id);
  }
});

signOutButton.addEventListener("click", async () => {
  try {
    await signOut(auth);
    window.location.replace("login.html");
  } catch (error) {
    showStatus(`Unable to sign out: ${error.message}`, "error");
  }
});

seedButton.addEventListener("click", async () => {
  if (Object.keys(state.albums).length > 0) {
    showStatus("Starter albums can only be added when the albums collection is empty.", "error");
    return;
  }

  const starterAlbums = [
    ["House of Balloons (Original)", 2011, "Mixtape"],
    ["Thursday (Original)", 2011, "Mixtape"],
    ["Echoes of Silence (Original)", 2011, "Mixtape"],
    ["Kiss Land", 2013, "Album"],
    ["Beauty Behind the Madness", 2015, "Album"],
    ["Starboy", 2016, "Album"],
    ["My Dear Melancholy,", 2018, "EP"],
    ["After Hours", 2020, "Album"],
    ["Dawn FM", 2022, "Album"],
    ["Hurry Up Tomorrow", 2025, "Album"]
  ];

  seedButton.disabled = true;
  try {
    const updates = {};
    for (const [name, release_year, type] of starterAlbums) {
      const albumRef = push(ref(database, "albums"));
      updates[`albums/${albumRef.key}`] = { id: albumRef.key, name, release_year, image: "", description: "", type };
    }
    await update(ref(database), updates);
    showStatus(`${starterAlbums.length} starter albums added. Add cover image URLs by editing each album.`, "success");
  } catch (error) {
    showStatus(`Unable to add starter albums: ${error.message}`, "error");
  } finally {
    seedButton.disabled = false;
  }
});

if (!firebaseConfigured) {
  showStatus("Firebase is not configured yet. Add your project settings in js/firebase-config.js.", "error");
} else {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      signedOutMessage.hidden = true;
      dashboard.hidden = false;
      signOutButton.hidden = false;
      if (!recordsLoaded) {
        loadData();
      }
    } else {
      dashboard.hidden = true;
      signOutButton.hidden = true;
      signedOutMessage.hidden = false;
    }
  }, (error) => {
    showStatus(`Unable to check sign-in status: ${error.message}`, "error");
  });
}
