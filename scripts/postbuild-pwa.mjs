#!/usr/bin/env node
/**
 * Post-processes Expo Web export (dist/) to add full native-feeling iOS PWA
 * metadata, manifest.json, robots.txt, apple-touch-icon, and noindex tags.
 */
import fs from 'fs';
import path from 'path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexHtmlPath = path.join(distDir, 'index.html');

// 1. robots.txt — strictly uncrawlable
fs.writeFileSync(path.join(distDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

// 2. Copy iOS Home Screen icon
const iconSrc = path.resolve(process.cwd(), 'assets/icon.png');
if (fs.existsSync(iconSrc)) {
  fs.copyFileSync(iconSrc, path.join(distDir, 'apple-touch-icon.png'));
}

// 3. PWA manifest.json
fs.writeFileSync(
  path.join(distDir, 'manifest.json'),
  JSON.stringify(
    {
      name: 'Clarity',
      short_name: 'Clarity',
      description: 'Private personal finance companion',
      start_url: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#101010',
      theme_color: '#101010',
      icons: [
        {
          src: '/apple-touch-icon.png',
          sizes: '1024x1024',
          type: 'image/png',
          purpose: 'any maskable',
        },
      ],
    },
    null,
    2
  )
);

// 4. Patch index.html for native iOS standalone feel + uncrawlable meta
if (fs.existsSync(indexHtmlPath)) {
  let html = fs.readFileSync(indexHtmlPath, 'utf-8');

  const pwaHead = `
    <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Clarity" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#101010" media="(prefers-color-scheme: dark)" />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <style>
      html, body, #root {
        height: 100dvh !important;
        overscroll-behavior: none;
        -webkit-tap-highlight-color: transparent;
        -webkit-touch-callout: none;
      }
    </style>
  `;

  html = html.replace(
    /<meta name="viewport"[^>]*>/i,
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />'
  );
  html = html.replace('</head>', `${pwaHead}\n</head>`);
  fs.writeFileSync(indexHtmlPath, html);
}

console.log('✓ iOS PWA metadata, manifest.json, icon, and robots.txt applied to dist/');
