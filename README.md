# The Weeknd discography

Static, vanilla JavaScript site using Firebase Authentication and Realtime Database. It can be hosted on GitHub Pages; no server or Firebase Storage is used.

## Firebase setup

1. Create a Firebase project and register a web app. Copy its configuration into `js/firebase-config.js`.
2. In **Authentication → Sign-in method**, enable **Email/Password**. Create admin accounts in **Authentication → Users**; this site intentionally does not expose public account creation.
3. Create a Realtime Database. Copy its exact database URL into `databaseURL` in `js/firebase-config.js`.
4. In **Authentication → Settings → Authorized domains**, add your GitHub Pages host (for example, `username.github.io`).
5. Apply these Realtime Database rules so the public can read catalog records and authenticated admins can manage all three collections:

   ```json
   {
     "rules": {
       "albums": {
         ".read": true,
         ".write": "auth != null"
       },
       "artists": {
         ".read": true,
         ".write": "auth != null"
       },
       "songs": {
         ".read": true,
         ".write": "auth != null"
       }
     }
   }
   ```

6. Publish the project root using GitHub Pages. Open `admin.html`, sign in, and use **Add starter albums** to create the requested initial album entries. The button appears while the albums collection is empty.

Album artwork is entered as a normal image URL in the album form; upload image files to the repository yourself and paste their public URLs. Artist feature entries use a name and optional image URL. Add songs to albums from either the album or song form, and select featured artists on individual songs.
The public index also lists Artist Features from the `artists` collection and shows albums linked to each artist.

## Database layout

The app stores records under `albums/{id}`, `songs/{id}`, and `artists/{id}`. Each object includes its Firebase key as `id`. Songs use `name`, `duration`, `album_id`, and `featured_artist_ids`, a map of linked artist IDs to `true`; the release year comes from the associated album. Multiple featured artists can be assigned to each song. Use the album editor’s track-order controls to arrange songs; the order is stored in the album’s `song_order` map.
