(function () {
  function isHlsUrl(url) {
    if (typeof url !== 'string') return false;
    try {
      return /\.m3u8(?:[?#]|$)/i.test(new URL(url).pathname);
    } catch {
      return /\.m3u8(?:[?#]|$)/i.test(url);
    }
  }

  function resolveOriginalUrl(streamUrl) {
    if (typeof streamUrl !== 'string') return streamUrl;
    try {
      const parsed = new URL(streamUrl);
      const proxiedUrl = parsed.searchParams.get('url');
      if (proxiedUrl) return decodeURIComponent(proxiedUrl);
    } catch {}
    return streamUrl;
  }

  function normalizeCastContentType(contentType, streamUrl) {
    const ct = String(contentType || '')
      .trim()
      .toLowerCase();
    if (ct.includes('mpegurl')) return 'application/vnd.apple.mpegurl';
    if (ct === 'audio/mpeg' || ct === 'audio/mp3') return 'audio/mpeg';
    if (ct === 'audio/aac' || ct === 'audio/aacp') return 'audio/aac';
    if (ct === 'audio/ogg' || ct === 'application/ogg') return 'audio/ogg';
    if (ct === 'video/mp2t' || ct === 'video/mpeg') return 'video/mp2t';
    if (ct === 'video/mp4' || ct === 'audio/mp4') return ct;
    if (ct === 'audio/ac3' || ct === 'audio/eac3') return ct;
    if (ct === 'audio/wav') return 'audio/wav';
    if (ct === 'audio/flac') return 'audio/flac';
    if (!ct) {
      const originalUrl = resolveOriginalUrl(streamUrl);
      if (isHlsUrl(originalUrl)) return 'application/vnd.apple.mpegurl';
    }
    return ct || 'audio/mpeg';
  }

  // HLS audio segment formats understood by the default Cast receiver. The
  // receiver cannot reliably sniff the audio codec from an audio-only manifest,
  // so the sender has to tell it what the segments contain.
  const HLS_SEGMENT_FORMATS = ['ts_aac', 'ts_he_aac', 'ts', 'aac', 'mp3'];

  function hlsPathInfo(streamUrl) {
    const resolved = resolveOriginalUrl(streamUrl);
    const fallbackPath = String(resolved || '').toLowerCase();
    try {
      const parsed = new URL(resolved);
      return { host: parsed.hostname.toLowerCase(), path: parsed.pathname.toLowerCase() };
    } catch {
      return { host: '', path: fallbackPath };
    }
  }

  // AIR publishes two flavours of audio-only HLS: raw ADTS `.aac` segments on
  // the airhlspush host, and AAC inside MPEG-TS on the bitgravity `pbaudioNNN`
  // mounts. Everything else (wavespb etc.) is MPEG-TS too.
  function isAudioOnlyHls(streamUrl) {
    const resolved = resolveOriginalUrl(streamUrl);
    if (!isHlsUrl(resolved)) return false;
    const { host, path } = hlsPathInfo(resolved);
    if (/(^|\.)airhlspush\.pc\.cdn\.bitgravity\.com$/.test(host)) return true;
    if (host === 'air.pc.cdn.bitgravity.com') return true;
    return /\.aac$/.test(path);
  }

  // Reads the first media segment out of an HLS media playlist and derives its
  // container format. Returns null for master playlists or unparseable input.
  function hlsSegmentFormatFromPlaylist(manifest) {
    if (typeof manifest !== 'string' || !manifest.includes('#EXTM3U')) return null;
    const segment = manifest
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    if (!segment) return null;
    let path = segment.toLowerCase();
    try {
      path = new URL(segment, 'https://example.invalid/').pathname.toLowerCase();
    } catch {}
    const ext = (path.split('.').pop() || '').split(/[?#]/)[0];
    if (ext === 'aac') return 'aac';
    if (ext === 'ts') return 'ts_aac';
    if (ext === 'mp3') return 'mp3';
    if (ext === 'm4s' || ext === 'mp4') return 'fmp4';
    return null;
  }

  // Returns the absolute URL of the first URI in an HLS playlist: a variant
  // playlist when the input is a master, or the first media segment when the
  // input is a media playlist.
  function firstHlsChildUrl(manifest, baseUrl) {
    if (typeof manifest !== 'string' || !manifest.includes('#EXTM3U')) return null;
    const child = manifest
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    if (!child) return null;
    try {
      return new URL(child, baseUrl || 'https://example.invalid/').toString();
    } catch {
      return child;
    }
  }

  function hlsSegmentFormatFor(streamUrl, manifest) {
    const fromPlaylist = hlsSegmentFormatFromPlaylist(manifest);
    if (fromPlaylist) return fromPlaylist;
    const { host, path } = hlsPathInfo(streamUrl);
    if (/(^|\.)airhlspush\.pc\.cdn\.bitgravity\.com$/.test(host)) return 'aac';
    if (/\.aac$/.test(path)) return 'aac';
    return 'ts_aac';
  }

  // Cast ranking: audio-only HLS first (the receiver's sweet spot), then
  // progressive audio, and only then video-carrying HLS (AIR's wavespb feeds,
  // which pack an H.264 track next to the audio and often fail on Cast).
  function castStreamRank(stream) {
    if (!stream || !stream.url) return 99;
    if (!isHlsUrl(resolveOriginalUrl(stream.url))) return 1;
    return isAudioOnlyHls(stream.url) ? 0 : 2;
  }

  function sortStreamsForCast(streams) {
    return [...(streams || [])]
      .filter((stream) => stream && stream.url)
      .sort((a, b) => {
        const rank = castStreamRank(a) - castStreamRank(b);
        if (rank !== 0) return rank;
        return (a.priority || Infinity) - (b.priority || Infinity);
      });
  }

  window.OpenRadioCast = {
    HLS_SEGMENT_FORMATS,
    castStreamRank,
    firstHlsChildUrl,
    hlsSegmentFormatFor,
    hlsSegmentFormatFromPlaylist,
    isAudioOnlyHls,
    isHlsUrl,
    normalizeCastContentType,
    resolveOriginalUrl,
    sortStreamsForCast,
  };
})();
