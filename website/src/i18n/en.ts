export const en = {
  'site.name': 'CADdrive',
  'site.tagline': 'Web-native collaborative 3D CAD, version control & browser FEM.',

  'a11y.skipToContent': 'Skip to main content',
  'a11y.primaryNav': 'Primary navigation',
  'a11y.breadcrumb': 'Breadcrumb',
  'a11y.openMenu': 'Open navigation menu',
  'a11y.closeMenu': 'Close navigation menu',
  'a11y.languageSwitcher': 'Switch language',
  'a11y.themeSwitcher': 'Color theme',
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',

  'nav.home': 'Home',
  'nav.features': 'Features',
  'nav.docs': 'Docs',
  'nav.academy': 'Academy',
  'nav.blog': 'Blog',
  'nav.research': 'Research',
  'nav.cta': 'Open CADdrive.com',

  'footer.identityHeading': 'CADdrive',
  'footer.researchHeading': 'Research & VERG',
  'footer.researchText':
    'Virtual Engineering Research Group (VERG), School of Engineering, University of Applied Sciences Upper Austria (FH OÖ), Campus Wels.',
  'footer.researchCollab':
    'Open for academic & commercial research collaborations.',
  'footer.linksHeading': 'Explore & Legal',
  'footer.imprint': 'Imprint',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.rss': 'RSS Feed',
  'footer.llms': 'llms.txt',
  'footer.copyright': '© 2023–2026 CADdrive — Dr. Georg Hackenberg & VERG (FH OÖ)',

  'blog.published': 'Published',
  'blog.updated': 'Updated',
  'blog.author': 'Author',
  'blog.readMore': 'Read article',
  'blog.backToBlog': 'Back to Blog',
  'blog.allPosts': 'All articles',

  'embed.youtubeNotice': 'Click to load video from youtube-nocookie.com',
  'embed.youtubeLoad': 'Load video',

  'lightbox.open': 'View full screen',
  'lightbox.close': 'Close full screen view',
  'lightbox.zoomIn': 'Zoom in',
  'lightbox.zoomOut': 'Reset zoom',
  'lightbox.prev': 'Previous image',
  'lightbox.next': 'Next image',

  'legal.tocHeading': 'On This Page',

  'privacy.optOut.heading': 'Analytics Opt-Out (Plausible)',
  'privacy.optOut.description':
    'You can opt out of cookieless Plausible Analytics on caddrive.org at any time. When opted out, no analytics script is loaded and zero requests are sent to analytics.mentawise.com.',
  'privacy.optOut.statusLabel': 'Current status',
  'privacy.optOut.statusActive': 'Active — anonymous pageviews enabled',
  'privacy.optOut.statusOptedOut': 'Opted out — zero analytics requests',
  'privacy.optOut.actionOptOut': 'Opt out of analytics',
  'privacy.optOut.actionOptIn': 'Re-enable analytics',
  'privacy.optOut.storageNote':
    'Only the local opt-out flag plausible_ignore is stored in your browser’s localStorage.',

  'error.notFoundTitle': 'Page not found',
  'error.notFoundBody':
    'The requested page could not be found. Choose a language or jump directly to one of our main sections.',
} as const;

export type TranslationKey = keyof typeof en;
