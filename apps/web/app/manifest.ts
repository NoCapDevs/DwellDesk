import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'DwellDesk',
    short_name: 'DwellDesk',
    description: 'Run your PG from your phone.',
    start_url: '/owner',
    display: 'standalone',
    background_color: '#F4F2EC',
    theme_color: '#0B3D34',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
