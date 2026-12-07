// Generic catalogue adapter for Hibiki. Metadata and playback URLs come from the configured API.
var API_KEY = "4F5A9C3D9A86FA54EACEDDD635185";
var API_BASES = [
    "https://server-hi-speed-iran.info",
    "https://hostinnegar.com",
    "https://windowsdiba.info"
];
var SOURCE_ID = "v8q2m9";
var USER_AGENT = "NanaTV/1.0";
var MEDIA_EXTENSIONS = [".m3u8", ".mpd", ".mp4", ".m4v", ".webm", ".mkv", ".mov", ".avi", ".ts", ".flv"];
var SOURCE_KEYS = ["sources", "source", "streams", "videos", "files", "links", "downloads"];
var titleCache = {};
var episodeCache = {};

function S(value) {
    return value === null || value === undefined ? "" : String(value);
}

function safeNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
}

function requestJson(path) {
    var lastError = null;
    for (var i = 0; i < API_BASES.length; i++) {
        var base = API_BASES[i].replace(/\/+$/, "");
        try {
            // Extension fetch runs through NANA's native HTTP bridge (OkHttp on Android),
            // not browser page fetch. CORS does not apply here, so do not wrap API requests
            // in a public Cloudflare URL proxy.
            var response = fetch(base + path, {
                headers: {
                    "User-Agent": USER_AGENT,
                    "Accept": "application/json",
                    "Cache-Control": "no-cache"
                }
            });
            var status = Number(response.status || 0);
            if (!response || response.ok === false || (status > 0 && (status < 200 || status >= 300))) {
                throw new Error("Catalogue API returned HTTP " + status);
            }
            var body = S(response.body);
            if (!body) throw new Error("Catalogue API returned an empty response");
            return { data: JSON.parse(body), base: base };
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError || new Error("Catalogue API is unavailable");
}

function categoryFromValue(value, fallback) {
    var text = S(value).toLowerCase();
    if (text.indexOf("serie") >= 0 || text.indexOf("series") >= 0 ||
        text.indexOf("episode") >= 0 || text.indexOf("tv") >= 0 ||
        text.indexOf("channel") >= 0) return "series";
    if (text.indexOf("movie") >= 0 || text.indexOf("film") >= 0 ||
        text.indexOf("poster") >= 0) return "movie";
    return fallback || "movie";
}

function catalogArray(data, fallback, base) {
    var out = [];
    function walk(node, defaultType, depth) {
        if (!node || depth > 12) return;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) walk(node[i], defaultType, depth + 1);
            return;
        }
        if (typeof node !== "object") return;

        if (Array.isArray(node.posters)) walk(node.posters, "movie", depth + 1);
        if (Array.isArray(node.channels)) walk(node.channels, "series", depth + 1);
        if (Array.isArray(node.results)) walk(node.results, defaultType, depth + 1);
        if (Array.isArray(node.items)) walk(node.items, defaultType, depth + 1);
        if (node.data && (Array.isArray(node.data) || typeof node.data === "object")) {
            walk(node.data, defaultType, depth + 1);
        }

        var id = node.id !== undefined && node.id !== null ? S(node.id) : "";
        var title = S(node.title || node.name || node.originalName).trim();
        if (id && title) {
            var rawType = node.type || node.category || node.mediaType || defaultType;
            out.push({
                raw: node,
                apiId: id,
                title: title,
                category: categoryFromValue(rawType, defaultType),
                base: base || API_BASES[0]
            });
        }
    }
    walk(data, fallback, 0);

    var seen = {};
    return out.filter(function (item) {
        var key = item.category + "::" + item.apiId;
        if (seen[key]) return false;
        seen[key] = true;
        return true;
    });
}

function rememberItem(item) {
    var raw = item.raw || {};
    var poster = raw.cover || raw.image || raw.poster || raw.posterUrl || "";
    if (poster && typeof poster === "object") poster = poster.url || poster.src || poster.optimized && poster.optimized.src || "";
    var year = safeNumber(raw.year || raw.seasonYear);
    var genres = [];
    if (Array.isArray(raw.genres)) {
        for (var i = 0; i < raw.genres.length; i++) {
            var value = raw.genres[i];
            var name = typeof value === "string" ? value : value && (value.name || value.title);
            if (name) genres.push(S(name));
        }
    } else if (typeof raw.genres === "string") {
        genres = raw.genres.split(/[,;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
    }

    var record = {
        id: item.category + "::" + item.apiId,
        apiId: item.apiId,
        category: item.category,
        title: item.title,
        posterUrl: S(poster),
        year: year,
        description: S(raw.description || raw.overview || raw.plot || ""),
        genres: genres,
        raw: raw,
        base: item.base || API_BASES[0]
    };
    titleCache[record.id] = record;
    return record;
}

function toAnimeTitle(record) {
    var raw = record.raw || {};
    return AnimeTitle({
        id: record.id,
        englishName: record.title,
        originalName: record.title,
        year: record.year,
        type: record.category === "movie" ? "movie" : "tv",
        episodeCount: safeNumber(raw.episodes_total || raw.episode_count || raw.episodesCount),
        availableEpisodeCount: Array.isArray(raw.episodes) ? raw.episodes.length : null,
        posterUrl: record.posterUrl || null,
        pageUrl: /^https?:\/\//i.test(S(raw.url || raw.pageUrl)) ? S(raw.url || raw.pageUrl) : null,
        description: record.description || null,
        genres: record.genres
    });
}

function catalogForSection(section, page) {
    var apiSection = section === "series" ? "serie" : "movie";
    var path = "/api/" + apiSection + "/by/filtres/0/created/" + page + "/" + API_KEY + "/";
    var response = requestJson(path);
    return catalogArray(response.data, section, response.base);
}

function allCatalogItems(offset, limit, category) {
    var pageSize = 30;
    var lastPage = Math.min(19, Math.floor(Math.max(offset + limit - 1, 0) / pageSize));
    var sections = category === "movie" ? ["movie"] :
        (category === "series" ? ["series"] : ["movie", "series"]);
    var combined = [];
    var successfulSections = 0;
    var firstError = null;

    for (var s = 0; s < sections.length; s++) {
        var succeeded = false;
        for (var page = 0; page <= lastPage; page++) {
            try {
                var items = catalogForSection(sections[s], page);
                succeeded = true;
                for (var i = 0; i < items.length; i++) combined.push(items[i]);
                if (items.length === 0) break;
            } catch (error) {
                if (!firstError) firstError = error;
                if (page === 0) break;
            }
        }
        if (succeeded) successfulSections++;
    }

    if (successfulSections === 0 && firstError) throw firstError;
    var seen = {};
    var records = [];
    for (var j = 0; j < combined.length; j++) {
        var key = combined[j].category + "::" + combined[j].apiId;
        if (seen[key]) continue;
        seen[key] = true;
        records.push(rememberItem(combined[j]));
    }
    return records;
}

function searchCatalog(query) {
    var response = requestJson("/api/search/" + encodeURIComponent(query) + "/" + API_KEY + "/");
    return catalogArray(response.data, "movie", response.base).map(rememberItem);
}

function selectedCategory(filters) {
    var value = filters && filters.type;
    if (Array.isArray(value)) value = value.length ? value[0] : "";
    if (value && typeof value === "object") value = value.include && value.include[0] || "";
    var text = S(value).toLowerCase();
    if (text === "movie" || text === "movies") return "movie";
    if (text === "series" || text === "tv" || text === "serie") return "series";
    return "all";
}

function findRecord(titleId) {
    var id = S(titleId);
    if (titleCache[id]) return titleCache[id];

    var separator = id.indexOf("::");
    if (separator <= 0) throw new Error("Invalid catalogue title id");
    var category = id.substring(0, separator);
    var apiId = id.substring(separator + 2);
    if (category !== "movie" && category !== "series") throw new Error("Unknown catalogue title type");

    for (var page = 0; page < 20; page++) {
        var items = catalogForSection(category, page);
        for (var i = 0; i < items.length; i++) {
            if (items[i].apiId === apiId) return rememberItem(items[i]);
        }
        if (items.length === 0) break;
    }

    try {
        var matches = searchCatalog(apiId);
        for (var m = 0; m < matches.length; m++) {
            if (matches[m].apiId === apiId && matches[m].category === category) return matches[m];
        }
    } catch (ignored) { }
    throw new Error("This title is no longer available in the catalogue");
}

function sourceArray(node) {
    var output = [];
    function walk(value, parentKey, depth) {
        if (!value || depth > 12) return;
        if (Array.isArray(value)) {
            for (var i = 0; i < value.length; i++) walk(value[i], parentKey, depth + 1);
            return;
        }
        if (typeof value !== "object") {
            if (typeof value === "string" && SOURCE_KEYS.indexOf(parentKey) >= 0 && /^https?:\/\//i.test(value)) {
                output.push({ url: value, type: parentKey === "downloads" ? "download" : "video" });
            }
            return;
        }

        var fields = ["url", "file", "src", "stream_url", "video_url", "download_url"];
        var urlField = "";
        for (var f = 0; f < fields.length; f++) {
            if (value[fields[f]]) { urlField = fields[f]; break; }
        }
        var url = urlField ? S(value[urlField]) : "";
        var clean = url.toLowerCase().split("?")[0].split("#")[0];
        var hasExtension = MEDIA_EXTENSIONS.some(function (ext) { return clean.endsWith(ext); });
        var kind = S(value.type || value.format || value.kind || parentKey).toLowerCase();
        var sourceContext = SOURCE_KEYS.indexOf(parentKey) >= 0 ||
            urlField === "file" || urlField === "src" ||
            urlField === "stream_url" || urlField === "video_url" ||
            urlField === "download_url";
        var typed = /hls|mp4|video|stream|dash|mpd|download|m3u8/.test(kind);
        if (url && /^https?:\/\//i.test(url) && (sourceContext || hasExtension || typed)) {
            output.push({
                url: url,
                type: kind,
                quality: S(value.quality || value.resolution || value.label),
                name: S(value.name || value.server || value.hoster || value.provider),
                language: S(value.language || value.lang || value.translation)
            });
        }

        for (var key in value) {
            if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
            if (SOURCE_KEYS.indexOf(key) >= 0 || key === "data" || key === "items" || key === "results") {
                walk(value[key], key, depth + 1);
            }
        }
    }
    walk(node, "", 0);

    var seen = {};
    return output.filter(function (item) {
        if (seen[item.url]) return false;
        seen[item.url] = true;
        return true;
    });
}

function isDownloadSource(source) {
    var kind = S(source.type).toLowerCase();
    var url = S(source.url).toLowerCase();
    return kind.indexOf("download") >= 0 ||
        url.indexOf("/download/") >= 0 ||
        url.indexOf("/dl/") >= 0 ||
        url.indexOf("attachment") >= 0;
}

function playerType(source) {
    // Keep the API's actual media type. Android's Media3 player handles HLS, DASH,
    // MP4/WebM and Matroska; labeling MKV as EMBED (the old behavior) made the APK
    // hand a real video file to a browser path that cannot demux it.
    var rawUrl = S(source.url).trim();
    var url = rawUrl.toLowerCase().split("?")[0].split("#")[0];
    var kind = S(source.type || source.format || source.kind).toLowerCase().trim();

    if (url.endsWith(".m3u8") || kind.indexOf("hls") >= 0 || kind === "m3u8" || kind === "application/vnd.apple.mpegurl" || kind === "application/x-mpegurl") {
        return "DIRECT_HLS";
    }
    if (url.endsWith(".mpd") || kind.indexOf("dash") >= 0 || kind === "mpd" || kind === "application/dash+xml") {
        return "DIRECT_DASH";
    }
    // Hibiki has no DIRECT_MKV link type. Progressive video containers use
    // DIRECT_MP4; the NANA TV Android player infers the actual MIME type from URL.
    if ([".mp4", ".m4v", ".mkv", ".webm", ".mov", ".avi", ".ts", ".flv"].some(function (ext) { return url.endsWith(ext); }) ||
        ["mp4", "m4v", "mkv", "matroska", "webm", "mov", "avi", "mpegts", "flv", "video/mp4", "video/x-matroska", "video/webm"].indexOf(kind) >= 0) {
        return "DIRECT_MP4";
    }
    // A generic "video"/"stream" label is not proof that the URL is a direct media file.
    return "EMBED";
}


function isTrailerSource(source) {
    var meta = (S(source.quality) + " " + S(source.type) + " " + S(source.name) + " " + S(source.language)).toLowerCase();
    if (/trailer|teaser|tizer|preview|promo|تیزر|تریلر/.test(meta)) return true;
    // Only the file name/path itself for URL matching: "preview" as a bare word is too generic
    // to trust in a path segment, but a file called trailer/teaser always is one.
    return /trailer|teaser|tizer/.test(cleanUrl(source.url).toLowerCase());
}

function cleanUrl(url) {
    return S(url).split("?")[0].split("#")[0];
}

function extensionOf(url) {
    var clean = cleanUrl(url).toLowerCase();
    var match = clean.match(/\.([a-z0-9]+)$/);
    return match ? "." + match[1] : "";
}

function normalizedQuality(source) {
    // The CCloud API's quality field is unreliable: real rows read like
    // "00MB دانلود 480 زیرنویس 720p" for a 480p file (a stale "720p" is stuck at the
    // end of almost every label). The file name carries the true resolution, so the URL
    // wins first; the label only fills in when the URL says nothing.
    var url = cleanUrl(source.url);
    var label = S(source.quality);
    var match = url.match(/(\d{3,4})p/i);
    if (match) return match[1] + "p";
    match = label.match(/(\d{3,4})\s*x\s*\d{3,4}/i);
    if (match) return match[1] + "p";
    match = label.match(/\b(1080|720|576|540|480|360)\b/);
    if (match) return match[1] + "p";
    match = label.match(/(\d{3,4})p/i);
    if (match) return match[1] + "p";
    match = url.match(/(\d{3,4})\s*x\s*\d{3,4}/i);
    if (match) return match[1] + "p";
    match = url.match(/\b(1080|720|576|540|480|360)\b/);
    if (match) return match[1] + "p";
    return null;
}

function inferTranslation(source) {
    var hay = (S(source.quality) + " " + S(source.type) + " " + S(source.name) + " " + S(source.language) + " " + S(source.url)).toLowerCase();
    if (/hardsub|hard-sub/.test(hay) || hay.indexOf("چسبیده") >= 0) return "HardSub";
    if (/softsub|soft-sub/.test(hay)) return "SoftSub";
    if (/duble|dubbed/.test(hay) || hay.indexOf("دوبله") >= 0) return "Dubbed";
    return source.language ? S(source.language) : null;
}

function containerRank(link) {
    if (link.type === "DIRECT_HLS") return 0;
    var ext = extensionOf(link.url);
    if (ext === ".mp4" || ext === ".m4v") return 1;
    if (ext === ".webm") return 2;
    return 3;
}

function qualityRank(link) {
    var match = S(link.quality).match(/^(\d{3,4})p$/i);
    return match ? parseInt(match[1], 10) : -1;
}

function toPlayerLinks(node) {
    var rows = sourceArray(node);
    var decorated = [];
    var seen = {};
    for (var i = 0; i < rows.length; i++) {
        var source = rows[i];
        if (!source.url || isDownloadSource(source)) continue;
        var type = playerType(source);
        // This repository has no embed-page resolver. Returning EMBED URLs created a
        // selectable item which the player could never resolve, so expose only direct media.
        if (type === "EMBED") continue;
        // The trailer stays playable, but it is its own dub: giving it translation "Trailer"
        // keeps it out of the quality menu of the real streams (the player groups qualities by
        // translation), while translationOptions() still offers it as its own row.
        var trailer = isTrailerSource(source);
        var quality = normalizedQuality(source);
        var translation = trailer ? "Trailer" : inferTranslation(source);
        var dedupeKey = type + "|" + quality + "|" + translation + "|" + extensionOf(source.url);
        if (seen[dedupeKey]) continue;
        seen[dedupeKey] = true;
        decorated.push({
            index: decorated.length,
            trailer: trailer,
            link: {
                // Pass the real CDN URL to NANA TV. On Android the app's own stream proxy handles
                // redirects, Range, Referer/User-Agent sessions, and HLS relative segment URLs.
                url: source.url,
                type: type,
                quality: quality,
                playerName: "CCloud",
                translation: translation,
                segments: [],
                videoId: null
            }
        });
    }
    decorated.sort(function (a, b) {
        // The trailer is never the default pick and never sits between real renditions.
        if (a.trailer !== b.trailer) return a.trailer ? 1 : -1;
        var rankDiff = containerRank(a.link) - containerRank(b.link);
        if (rankDiff !== 0) return rankDiff;
        var qualityDiff = qualityRank(b.link) - qualityRank(a.link);
        if (qualityDiff !== 0) return qualityDiff;
        return a.index - b.index;
    });
    return decorated.map(function (entry) { return entry.link; });
}

function collectEpisodeArrays(root) {
    var output = [];
    function walk(node, depth) {
        if (!node || depth > 12) return;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
            return;
        }
        if (typeof node !== "object") return;
        if (Array.isArray(node.episodes)) {
            output.push({ owner: node, episodes: node.episodes });
            return;
        }
        var keys = ["seasons", "data", "results", "items", "series"];
        for (var k = 0; k < keys.length; k++) {
            if (node[keys[k]]) walk(node[keys[k]], depth + 1);
        }
    }
    walk(root, 0);
    if (output.length === 0 && Array.isArray(root) && root.length > 0) {
        var looksLikeEpisodes = root.some(function (item) {
            return item && typeof item === "object" &&
                (item.sources || item.url || item.files || item.streams);
        });
        if (looksLikeEpisodes) output.push({ owner: {}, episodes: root });
    }
    return output;
}

function loadSeriesGroups(record) {
    var path = "/api/season/by/serie/" + encodeURIComponent(record.apiId) + "/" + API_KEY + "/";
    var response = requestJson(path);
    var containers = collectEpisodeArrays(response.data);
    var groups = [];

    for (var s = 0; s < containers.length; s++) {
        var container = containers[s];
        var owner = container.owner || {};
        var groupId = record.id + "::season::" + s;
        var groupTitle = S(owner.title || owner.name || owner.season || "Season " + (s + 1));
        var episodes = [];

        for (var e = 0; e < container.episodes.length; e++) {
            var rawEpisode = container.episodes[e];
            if (!rawEpisode || typeof rawEpisode !== "object") continue;
            var apiEpisodeId = rawEpisode.id !== undefined && rawEpisode.id !== null ?
                S(rawEpisode.id) : S(rawEpisode.episode_id || e + 1);
            var episodeId = record.id + "::s" + s + "::e" + e + "::" + apiEpisodeId;
            var number = safeNumber(rawEpisode.number || rawEpisode.ordinal ||
                rawEpisode.episode_number || rawEpisode.episode || e + 1);
            var episodeTitle = S(rawEpisode.title || rawEpisode.name || rawEpisode.label ||
                "Episode " + (number || e + 1));
            episodeCache[episodeId] = { raw: rawEpisode, record: record, base: response.base };
            episodes.push({ id: episodeId, number: number || e + 1, title: episodeTitle });
        }
        if (episodes.length > 0) {
            groups.push({ id: groupId, title: groupTitle, episodes: episodes, qualityLabel: null });
        }
    }
    return groups;
}

var Provider = {
    search: function (requestJson) {
        var request = JSON.parse(S(requestJson));
        var offset = Math.max(Number(request.offset || 0), 0);
        var limit = Math.min(Math.max(Number(request.limit || 20), 1), 60);
        var category = selectedCategory(request.filters || {});
        var query = S(request.query).trim();
        var records = query ? searchCatalog(query) : allCatalogItems(offset, limit, category);
        if (category !== "all") {
            records = records.filter(function (record) { return record.category === category; });
        }
        return records.slice(offset, offset + limit).map(toAnimeTitle);
    },

    latest: function (limit) {
        var count = Math.min(Math.max(Number(limit || 20), 1), 60);
        return allCatalogItems(0, count, "all").slice(0, count).map(toAnimeTitle);
    },

    getById: function (id) {
        return toAnimeTitle(findRecord(id));
    },

    getSettings: function () {
        return {
            sortOptions: [{ id: "created", title: "Recently added" }],
            filters: [{
                id: "type",
                title: "Content type",
                type: "select",
                options: [
                    { id: "movie", title: "Movies" },
                    { id: "series", title: "TV Series" }
                ]
            }]
        };
    },

    getPlaybackGroups: function (titleId) {
        var record = findRecord(titleId);
        if (record.category === "movie") {
            var episodeId = record.id + "::full";
            episodeCache[episodeId] = { raw: record.raw, record: record, base: record.base };
            return [{
                id: record.id + "::movie",
                title: "Movie",
                episodes: [{ id: episodeId, number: 1, title: "Full movie" }],
                qualityLabel: null
            }];
        }
        return loadSeriesGroups(record);
    },

    getPlayerLinks: function (titleId, groupId, episodeId) {
        var record = findRecord(titleId);
        var cached = episodeCache[S(episodeId)];
        if (!cached && record.category === "series") {
            loadSeriesGroups(record);
            cached = episodeCache[S(episodeId)];
        }
        if (!cached && record.category === "movie") {
            cached = { raw: record.raw, record: record, base: record.base };
            episodeCache[S(episodeId)] = cached;
        }
        if (!cached) throw new Error("Episode data expired; reopen the episode list and try again");
        var links = toPlayerLinks(cached.raw || record.raw || {});
        return links;
    }
};
