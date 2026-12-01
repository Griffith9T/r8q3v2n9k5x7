// Browser resolver for NANA TV's three WordPress scraper sites.
// Hibiki's Android/Desktop browser bridge captures real .m3u8/.mpd/.mp4 requests
// from the source page and its nested player frames. The "no-player" sentinel keeps
// probing active while those requests are made; the host validates captured streams.
var Provider = {
  browserScript: function (linkJson) {
    return "(function () {\n" +
      "  try {\n" +
      "    var videos = document.querySelectorAll('video');\n" +
      "    for (var i = 0; i < videos.length; i++) {\n" +
      "      var video = videos[i];\n" +
      "      try { video.muted = true; video.volume = 0; video.playsInline = true; } catch (e) {}\n" +
      "      if (video.paused && typeof video.play === 'function') {\n" +
      "        try { var p = video.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}\n" +
      "      }\n" +
      "    }\n" +
      "  } catch (e) {}\n" +
      "  return 'no-player';\n" +
      "})()";
  }
};