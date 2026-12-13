# ThinBlog

The blog is in `index.html`; the interactive dome model and its instructions are in [canopy](canopy/).

## Build the site

Requires Node.js 20.19+ or 22.12+:

```powershell
cd canopy
npm.cmd ci
npm.cmd test
npm.cmd run build
```

Serve the root `index.html` alongside the contents of `canopy/dist` at the `canopy/` URL. The GitHub Actions workflow builds this layout and deploys it to GitHub Pages; in repository settings, set Pages' source to **GitHub Actions**. The source `canopy/index.html` requires Vite and is not itself a standalone static build.
