import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const calls = [];
const movie = {
  id: 501,
  type: "movie",
  title: "Test Film",
  description: "Movie description",
  year: 2024,
  imdb: 7.8,
  image: "https://images.example.test/movie.jpg",
  genres: [{ id: 10, title: "Drama" }],
  sources: [
    { id: 1, quality: "1080p", type: "m3u8", name: "HLS CDN", url: "https://media.example.test/master.m3u8" },
    { id: 2, quality: "720p", type: "mp4", name: "MP4 CDN", url: "https://media.example.test/movie.mp4" },
    { id: 3, quality: "Original", type: "mkv", name: "MKV CDN", url: "https://media.example.test/movie.mkv" },
    { id: 4, quality: "Download", type: "download", url: "https://media.example.test/download?id=501" }
  ]
};
const series = {
  id: 702,
  type: "serie",
  title: "Test Series",
  description: "Series description",
  year: 2023,
  imdb: 8.1,
  image: "https://images.example.test/series.jpg",
  genres: [{ id: 20, title: "Drama" }]
};
const seasonData = {
  seasons: [{
    id: 31,
    title: "Season 1",
    episodes: [{
      id: 901,
      number: 1,
      title: "Episode 1",
      sources: [
        { id: 1, quality: "720p", type: "mp4", name: "Series CDN", url: "https://media.example.test/episode.mp4" }
      ]
    }]
  }]
};

function ok(data) {
  return { ok: true, status: 200, body: JSON.stringify(data), headers: {} };
}

function mockFetch(url) {
  calls.push(String(url));
  const parsed = new URL(url);
  const path = parsed.pathname;
  if (path.startsWith("/api/movie/by/filtres/")) return ok([movie]);
  if (path.startsWith("/api/serie/by/filtres/")) return ok([series]);
  if (path.startsWith("/api/search/")) return ok({ posters: [movie, series] });
  if (path.startsWith("/api/season/by/serie/")) return ok(seasonData);
  if (path.startsWith("/api/country/all/") || path.startsWith("/api/genre/all/")) return ok([]);
  throw new Error("Unexpected CCloud API route: " + path);
}

const context = {
  fetch: mockFetch,
  AnimeTitle(fields) { return fields; },
  console
};
vm.createContext(context);
vm.runInContext(fs.readFileSync("extensions/v8q2m9.js", "utf8"), context);

const provider = context.Provider;
assert.ok(provider, "Hibiki Provider object is present");

const latest = provider.latest(20);
assert.equal(latest.length, 2);
assert.equal(latest[0].id, "movie::501");
assert.equal(latest[1].id, "series::702");

const search = provider.search(JSON.stringify({ query: "Test", offset: 0, limit: 20 }));
assert.equal(search.length, 2);

const settings = provider.getSettings();
assert.ok(settings.filters.some((filter) => filter.id === "type"));

const movieGroups = provider.getPlaybackGroups("movie::501");
assert.equal(movieGroups.length, 1);
const movieLinks = provider.getPlayerLinks("movie::501", movieGroups[0].id, movieGroups[0].episodes[0].id);
assert.equal(movieLinks.length, 3);
assert.equal(movieLinks[0].type, "DIRECT_HLS");
assert.equal(movieLinks[1].type, "DIRECT_MP4");
assert.equal(movieLinks[2].type, "DIRECT_MKV");
assert.ok(movieLinks.every((link) => !link.url.includes("workers.dev")));
assert.equal(movieLinks[0].playerName, "HLS CDN");
assert.equal(movieLinks[0].quality, "1080p");
assert.equal(movieLinks[1].playerName, "MP4 CDN");
assert.equal(movieLinks[1].quality, "720p");
assert.equal(movieLinks[2].playerName, "MKV CDN");
assert.equal(movieLinks[2].quality, "Original");
assert.equal(movieLinks[0].url, "https://media.example.test/master.m3u8");

const seriesGroups = provider.getPlaybackGroups("series::702");
assert.equal(seriesGroups.length, 1);
const episode = seriesGroups[0].episodes[0];
const episodeLinks = provider.getPlayerLinks("series::702", seriesGroups[0].id, episode.id);
assert.equal(episodeLinks.length, 1);
assert.equal(episodeLinks[0].type, "DIRECT_MP4");
assert.equal(episodeLinks[0].url, "https://media.example.test/episode.mp4");

assert.ok(calls.some((url) => url.includes("server-hi-speed-iran.info/api/movie/")));
assert.ok(calls.some((url) => url.includes("server-hi-speed-iran.info/api/serie/")));
assert.ok(calls.some((url) => url.includes("server-hi-speed-iran.info/api/search/")));
assert.ok(calls.some((url) => url.includes("server-hi-speed-iran.info/api/season/")));
assert.ok(calls.every((url) => !url.includes("workers.dev")), "catalog API calls should not depend on the Cloudflare worker");

console.log("CCloud source contract tests passed.");
