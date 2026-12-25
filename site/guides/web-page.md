# Show a diagram on a web page

Put an imported diagram on a page, where visitors can turn it and zoom in. When the file is updated, the page shows the new diagram.

It assumes you have [imported](/quick-start/install) a diagram called `infra.mariner`.

## Get the viewer

[Mariner viewer](https://github.com/IORoot/mariner-viewer) is one script. Build it once:

```sh
git clone https://github.com/IORoot/mariner-viewer.git
cd mariner-viewer
npm install
npm run build
```

Copy `dist/mariner-viewer.js` to your site, and put `infra.mariner` beside it.

## Add it to the page

```html
<script src="mariner-viewer.js"></script>

<mariner-viewer src="infra.mariner" style="height: 70vh"></mariner-viewer>
```

The page has to come from a web server. A browser doesn't let a page opened from disk read other files. To try it on your own machine:

```sh
npx serve .
```

The import record isn't needed on the site. The diagram loads product icons from `cdn.simpleicons.org`, so allow that address if the page has a content security policy.

## Show changes without a reload

`watch` reads the file again every so many seconds:

```html
<mariner-viewer src="infra.mariner" watch="60"></mariner-viewer>
```

Together with [updating in CI](/guides/update-in-ci), the page follows your code.

## In Markdown or another framework

The Mariner docs show how to draw a diagram [in a page of your own](https://ioroot.github.io/mariner-docs/quick-start/browser), and with [remark](https://ioroot.github.io/mariner-docs/quick-start/remark) or [markdown-it](https://ioroot.github.io/mariner-docs/quick-start/markdown-it).
