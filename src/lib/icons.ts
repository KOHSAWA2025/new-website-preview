/** Browser tab and home screen icons. Raise `v` when the logo changes: browsers keep icons for a long time under the same address. */
const v = 2
export const icons = {
  icon: [
    { url: `/favicon.ico?v=${v}`, sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
    { url: `/favicon.svg?v=${v}`, sizes: 'any', type: 'image/svg+xml' },
  ],
  apple: { url: `/apple-touch-icon.png?v=${v}`, sizes: '180x180' },
}
