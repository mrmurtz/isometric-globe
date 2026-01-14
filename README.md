# Interactive 3D Globe

An interactive 3D globe implementation inspired by [Stripe's globe blog post](https://stripe.com/blog/globe).

## Features

- **Scroll-based rotation**: The globe rotates smoothly as you scroll the page
- **WebGL rendering**: High-performance 3D rendering using Three.js
- **Optimized performance**: Antialiasing disabled for better performance on all devices
- **Smooth animations**: 60fps animations with throttled scroll handlers
- **Responsive design**: Works on desktop and mobile devices

## Technical Details

Based on Stripe's implementation:
- Uses WebGLRenderer with `antialias: false` for optimal performance
- Scroll events throttled to 16ms (60fps) using Lodash
- Globe rotates based on scroll delta with `SCROLL_EPSILON = 0.0016`
- Automatically moves off-screen when scrolling past the viewport

## Getting Started

### Option 1: Simple HTTP Server

Due to CORS restrictions with loading textures, you'll need to run a local server:

**Using Python 3:**
```bash
python3 -m http.server 8000
```

**Using Node.js (with http-server):**
```bash
npx http-server -p 8000
```

**Using PHP:**
```bash
php -S localhost:8000
```

Then open `http://localhost:8000` in your browser.

### Option 2: Direct File Access

You can open `index.html` directly in your browser, but texture loading may fail due to CORS. The globe will still work with a fallback procedural material.

## File Structure

```
globe/
├── index.html      # Main HTML file
├── globe.js        # Globe implementation
└── README.md       # This file
```

## Customization

You can customize the globe by modifying constants in `globe.js`:

- `SCROLL_EPSILON`: Controls rotation sensitivity (default: 0.0016)
- `GLOBE_TRIGGER_TOP`: Scroll position where globe moves off-screen (default: window.innerHeight)
- Sphere geometry segments (currently 64x64)
- Lighting intensity and colors
- Texture URLs

## Browser Support

- Modern browsers with WebGL support
- Chrome, Firefox, Safari, Edge (latest versions)
- Mobile browsers (with minor performance adjustments)

## Performance Notes

- Antialiasing is disabled for better performance (as per Stripe's implementation)
- Scroll events are throttled to prevent performance issues
- Animations pause during scrolling to ensure smooth rotation
- The globe is hidden off-screen when scrolled past to save resources

## Credits

Inspired by Stripe's globe implementation: https://stripe.com/blog/globe

Built with:
- [Three.js](https://threejs.org/) - 3D graphics library
- [Lodash](https://lodash.com/) - Utility functions

