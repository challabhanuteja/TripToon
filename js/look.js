// The colours of the video, light and dark. Everything that is drawn takes its colours from here
// (stage.look), so a new part of the video fits both looks by itself.
export const LOOKS = {
  light: {
    ink: '#17303a', halo: '#ffffff',             // words, and the edge around words on the map
    paper: '#ffffff', wash: '#e6f5fa', sky: '#a9dcec',      // name tags and cards, soft boxes, the circle behind a vehicle
    route: '#ff3d5a', casing: '#ffffff', ahead: 'rgba(23,48,58,.38)', dot: '#17303a',      // the way, its edge, the way still to go, places still to come
    yellow: '#ffc61a', onYellow: '#17303a',
    shade: 'rgba(12,37,48,.18)', shadow: 0.24, glow: null,      // under name tags, under vehicles, light around vehicles
    map: { land: '#edf3e3', wood: '#d3e7c2', ice: '#ffffff', town: '#e3e4dc', sea: '#93d3e8', road: '#ffffff', edge: '#cfd6c6', rail: '#b4bdb3', border: '#8fa58c', text: '#4b6166', hillDark: '#6f9075', hillLight: '#ffffff', hillEdge: '#8aa58a' },
  },
  dark: {
    ink: '#f2f8fa', halo: '#0b171e',
    paper: '#14232c', wash: '#273b46', sky: '#4b8199',
    route: '#ff5f78', casing: '#ffffff', ahead: 'rgba(226,240,245,.6)', dot: '#7f98a3',
    yellow: '#ffc61a', onYellow: '#17303a',
    shade: 'rgba(0,0,0,.35)', shadow: 0.45, glow: '214,238,247',
    map: { land: '#2e4553', wood: '#2c5750', ice: '#62767f', town: '#3a525f', sea: '#0e2233', road: '#6b828d', edge: '#24343c', rail: '#54686f', border: '#9db6bf', text: '#d3e1e6', hillDark: '#142027', hillLight: '#6c858f', hillEdge: '#1b2a31' },
  },
};
