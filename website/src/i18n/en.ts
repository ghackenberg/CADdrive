export const en = {
  'site.name': 'CADdrive',
  'site.tagline': 'Web-native collaborative 3D CAD, version control & browser FEM.',

  'a11y.skipToContent': 'Skip to main content',
  'a11y.primaryNav': 'Primary navigation',
  'a11y.breadcrumb': 'Breadcrumb',
  'a11y.openMenu': 'Open navigation menu',
  'a11y.closeMenu': 'Close navigation menu',
  'a11y.languageSwitcher': 'Switch language',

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

  'legal.tocHeading': 'On This Page',

  'error.notFoundTitle': 'Page not found',
  'error.notFoundBody':
    'The requested page could not be found. Choose a language or jump directly to one of our main sections.',
} as const;

export type TranslationKey = keyof typeof en;
