import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./cast-utils.js', import.meta.url), 'utf8');
// Expose the WHATWG URL API that browsers (and the real app) provide; Node's
// vm context only ships ECMAScript globals.
const context = { window: {}, globalThis: {}, URL };
vm.runInNewContext(source, context);
const castUtils = context.window.OpenRadioCast;

test('native HLS streams keep the HLS MIME type', () => {
  assert.equal(
    castUtils.normalizeCastContentType(
      'application/vnd.apple.mpegurl',
      'https://example.com/live/stream.m3u8'
    ),
    'application/vnd.apple.mpegurl'
  );

  assert.equal(
    castUtils.normalizeCastContentType('', 'https://example.com/live/stream.m3u8?token=abc'),
    'application/vnd.apple.mpegurl'
  );
});

test('proxy MPEG-TS output is NOT mislabeled as HLS just because .m3u8 appears in the proxy query string', () => {
  const proxyUrl =
    'https://openradio-hls-proxy.example.workers.dev?url=https%3A%2F%2Fexample.com%2Flive%2Fstream.m3u8&contentType=video%2FMP2T';

  assert.equal(castUtils.normalizeCastContentType('video/MP2T', proxyUrl), 'video/mp2t');
});

test('AIR audio-only HLS feeds are detected for Cast preference', () => {
  assert.equal(
    castUtils.isAudioOnlyHls(
      'https://air.pc.cdn.bitgravity.com/air/live/pbaudio218/chunklist.m3u8'
    ),
    true
  );
  assert.equal(
    castUtils.isAudioOnlyHls(
      'https://airhlspush.pc.cdn.bitgravity.com/httppush/hlspbaudio137/hlspbaudio137_Auto.m3u8'
    ),
    true
  );
  assert.equal(
    castUtils.isAudioOnlyHls(
      'https://radio.wavespb.com/live/e47c5f0cec4af335/e47c5f0cec4af335.m3u8'
    ),
    false
  );
  assert.equal(castUtils.isAudioOnlyHls('https://example.com/live.mp3'), false);
});

test('HLS segment format is inferred from the playlist, then the host', () => {
  const aacPlaylist = '#EXTM3U\n#EXTINF:9.7,\nradiovishnu123.aac\n';
  const tsPlaylist = '#EXTM3U\n#EXTINF:9.7,\nmedia_6483.ts\n';

  assert.equal(castUtils.hlsSegmentFormatFromPlaylist(aacPlaylist), 'aac');
  assert.equal(castUtils.hlsSegmentFormatFromPlaylist(tsPlaylist), 'ts_aac');
  assert.equal(
    castUtils.hlsSegmentFormatFromPlaylist('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n'),
    null
  );

  assert.equal(
    castUtils.hlsSegmentFormatFor(
      'https://airhlspush.pc.cdn.bitgravity.com/httppush/hlspbaudio137/hlspbaudio137_Auto.m3u8'
    ),
    'aac'
  );
  assert.equal(
    castUtils.hlsSegmentFormatFor(
      'https://air.pc.cdn.bitgravity.com/air/live/pbaudio218/chunklist.m3u8'
    ),
    'ts_aac'
  );
  assert.equal(
    castUtils.hlsSegmentFormatFor(
      'https://radio.wavespb.com/live/e47c5f0cec4af335/e47c5f0cec4af335.m3u8'
    ),
    'ts_aac'
  );
  // The manifest wins over the host heuristic.
  assert.equal(
    castUtils.hlsSegmentFormatFor(
      'https://radio.wavespb.com/live/e47c5f0cec4af335/e47c5f0cec4af335.m3u8',
      aacPlaylist
    ),
    'aac'
  );
});

test('Cast stream sorting prefers audio-only HLS over video-carrying HLS', () => {
  const sorted = castUtils.sortStreamsForCast([
    {
      url: 'https://radio.wavespb.com/live/aaa/aaa.m3u8',
      codec: 'HLS',
      priority: 1,
    },
    {
      url: 'https://example.com/live.mp3',
      codec: 'MP3',
      priority: 3,
    },
    {
      url: 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio218/chunklist.m3u8',
      codec: 'HLS',
      priority: 2,
    },
  ]);

  // Array.from builds the comparison array in this realm; the sorted array was
  // created inside the vm context and has a different prototype.
  assert.deepEqual(
    Array.from(sorted, (stream) => stream.url),
    [
      'https://air.pc.cdn.bitgravity.com/air/live/pbaudio218/chunklist.m3u8',
      'https://example.com/live.mp3',
      'https://radio.wavespb.com/live/aaa/aaa.m3u8',
    ]
  );
});

test('first HLS child resolves relative to the manifest URL', () => {
  const master =
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=64000\nchunklist.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=32000\nlow.m3u8\n';
  assert.equal(
    castUtils.firstHlsChildUrl(
      master,
      'https://air.pc.cdn.bitgravity.com/air/live/pbaudio132/playlist.m3u8'
    ),
    'https://air.pc.cdn.bitgravity.com/air/live/pbaudio132/chunklist.m3u8'
  );

  const media = '#EXTM3U\n#EXTINF:8.3,\nmedia_6483.ts\n';
  assert.equal(
    castUtils.firstHlsChildUrl(media, 'https://radio.wavespb.com/live/aaa/aaa.m3u8'),
    'https://radio.wavespb.com/live/aaa/media_6483.ts'
  );
  assert.equal(castUtils.firstHlsChildUrl('not a playlist', 'https://example.com/a.m3u8'), null);
});

test('concrete content types are trusted over URL sniffing', () => {
  assert.equal(
    castUtils.normalizeCastContentType('audio/aac', 'https://example.com/playlist.m3u8?token=abc'),
    'audio/aac'
  );

  assert.equal(
    castUtils.normalizeCastContentType('audio/ogg', 'https://example.com/playlist.m3u8'),
    'audio/ogg'
  );

  assert.equal(
    castUtils.normalizeCastContentType('audio/mpeg', 'https://example.com/stream.mp3'),
    'audio/mpeg'
  );
});
