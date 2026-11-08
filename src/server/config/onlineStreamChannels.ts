export interface OnlineStreamChannelConfig {
  name: string;
  type: 'player' | 'direct';
  url: string;
  tvgId?: string;
  tvgLogo?: string;
  group?: string;
}

export const ONLINE_STREAM_CHANNELS: OnlineStreamChannelConfig[] = [
  { name: 'M1', type: 'player', url: 'https://onlinestream.live/m1/videoplayer/5901-1', tvgId: 'M1.hu@SD', tvgLogo: 'https://i.imgur.com/r4tgKZK.png', group: 'onlinestream.live' },
  { name: 'TV2', type: 'player', url: 'https://onlinestream.live/tv2/videoplayer/6143-1', tvgId: 'TV2.hu@SD', tvgLogo: 'https://upload.wikimedia.org/wikipedia/commons/9/9e/TV2_logo.png', group: 'onlinestream.live' },
  { name: 'RTL', type: 'player', url: 'https://onlinestream.live/rtl/videoplayer/6141-1', tvgId: 'RTL.hu@SD', tvgLogo: 'https://i.imgur.com/ruRshE1.png', group: 'onlinestream.live' },
  { name: 'M2', type: 'player', url: 'https://onlinestream.live/m2--petofi-tv/videoplayer/5902-1', tvgId: 'M2.hu@SD', tvgLogo: 'https://i.imgur.com/B0nYT0l.png', group: 'onlinestream.live' },
  { name: 'M4 Sport', type: 'player', url: 'https://onlinestream.live/m4-sport/videoplayer/5903-5', tvgId: 'M4Sport.hu@SD', tvgLogo: 'https://i.imgur.com/TQ4uJZk.png' },
  { name: 'M5', type: 'player', url: 'https://onlinestream.live/m5/videoplayer/5904-1', tvgId: 'M5.hu@SD', tvgLogo: 'https://i.imgur.com/y21wFd0.png', group: 'onlinestream.live' },
  { name: 'Duna', type: 'player', url: 'https://onlinestream.live/duna/videoplayer/5905-1', tvgId: 'Duna.hu@SD', tvgLogo: 'https://i.imgur.com/oPbsSlp.png', group: 'onlinestream.live' },
  { name: 'Duna World', type: 'player', url: 'https://onlinestream.live/duna-world--m4-sport/videoplayer/5906-2', tvgId: 'DunaWorld.hu@SD', tvgLogo: 'https://i.imgur.com/uOBQJZS.png' },
  { name: 'Max4', type: 'player', url: 'https://onlinestream.live/max4/videoplayer/8714-1', tvgId: '341', tvgLogo: 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Max4_logo.png', group: 'onlinestream.live' },
  { name: 'HírTV', type: 'player', url: 'https://onlinestream.live/hir-tv/videoplayer/4740-1', tvgId: 'HirTV.hu@SD', tvgLogo: 'https://i.imgur.com/xmIUDRN.png', group: 'onlinestream.live' },
  { name: 'Spektrum Home', type: 'player', url: 'https://onlinestream.live/spektrum-home/videoplayer/6589-1', tvgLogo: 'https://i.imgur.com/VaVi65F.png' },
  { name: 'Kronehit TV', type: 'direct', url: 'http://bitcdn-kronehit.bitmovin.com/v2/hls/chunklist_b1628000.m3u8', tvgLogo: 'https://i.imgur.com/dQJQv1X.png', group: 'onlinestream.live' },
];
