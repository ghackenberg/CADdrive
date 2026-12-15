import type { TranslationKey } from './en';

export const fr: Record<TranslationKey, string> = {
  'site.name': 'CADdrive',
  'site.tagline': 'CAO 3D collaborative native du web, gestion de versions et MEF dans le navigateur.',

  'a11y.skipToContent': 'Aller au contenu principal',
  'a11y.primaryNav': 'Navigation principale',
  'a11y.breadcrumb': 'Fil d’Ariane',
  'a11y.openMenu': 'Ouvrir le menu de navigation',
  'a11y.closeMenu': 'Fermer le menu de navigation',
  'a11y.languageSwitcher': 'Changer de langue',
  'a11y.themeSwitcher': 'Thème de couleur',
  'theme.system': 'Système',
  'theme.light': 'Clair',
  'theme.dark': 'Sombre',

  'nav.home': 'Accueil',
  'nav.features': 'Fonctionnalités',
  'nav.docs': 'Documentation',
  'nav.academy': 'Académie',
  'nav.blog': 'Blog',
  'nav.research': 'Recherche',
  'nav.cta': 'Ouvrir CADdrive.com',

  'footer.identityHeading': 'CADdrive',
  'footer.researchHeading': 'Recherche & VERG',
  'footer.researchText':
    'Virtual Engineering Research Group (VERG), Faculté d’ingénierie, Haute École spécialisée de Haute-Autriche (FH OÖ), Campus de Wels.',
  'footer.researchCollab':
    'Ouvert aux collaborations de recherche académiques et industrielles.',
  'footer.linksHeading': 'Explorer & Mentions',
  'footer.imprint': 'Mentions légales',
  'footer.privacy': 'Confidentialité',
  'footer.terms': 'Conditions',
  'footer.rss': 'Flux RSS',
  'footer.llms': 'llms.txt',
  'footer.copyright': '© 2023–2026 CADdrive — Dr. Georg Hackenberg & VERG (FH OÖ)',

  'blog.published': 'Publié le',
  'blog.updated': 'Mis à jour le',
  'blog.author': 'Auteur',
  'blog.readMore': 'Lire l’article',
  'blog.backToBlog': 'Retour au blog',
  'blog.allPosts': 'Tous les articles',

  'embed.youtubeNotice': 'Cliquez pour charger la vidéo depuis youtube-nocookie.com',
  'embed.youtubeLoad': 'Charger la vidéo',

  'lightbox.open': 'Afficher en plein écran',
  'lightbox.close': 'Fermer le plein écran',
  'lightbox.zoomIn': 'Zoomer',
  'lightbox.zoomOut': 'Réinitialiser le zoom',
  'lightbox.prev': 'Image précédente',
  'lightbox.next': 'Image suivante',

  'legal.tocHeading': 'Sur cette page',

  'privacy.optOut.heading': 'Désactivation de la mesure d’audience (Plausible)',
  'privacy.optOut.description':
    'Vous pouvez désactiver à tout moment la mesure d’audience sans cookies Plausible Analytics sur caddrive.org. En cas de désactivation, aucun script n’est chargé et aucune requête n’est envoyée à analytics.mentawise.com.',
  'privacy.optOut.statusLabel': 'Statut actuel',
  'privacy.optOut.statusActive': 'Actif — pages vues anonymes activées',
  'privacy.optOut.statusOptedOut': 'Désactivé — aucune requête d’analyse',
  'privacy.optOut.actionOptOut': 'Désactiver l’analyse',
  'privacy.optOut.actionOptIn': 'Réactiver l’analyse',
  'privacy.optOut.storageNote':
    'Seul l’indicateur local plausible_ignore est enregistré dans le localStorage de votre navigateur.',

  'error.notFoundTitle': 'Page introuvable',
  'error.notFoundBody':
    'La page demandée est introuvable. Choisissez une langue ou accédez directement à l’une de nos sections principales.',
} as const;
