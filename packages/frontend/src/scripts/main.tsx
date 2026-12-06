import 'process/browser'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { Helmet } from 'react-helmet'
import { BrowserRouter } from 'react-router-dom'

import { AppHeaderBoot } from './components/layout/AppHeaderBoot'
import { LoadingView } from './components/views/Loading'
import { getInitialResolvedTheme, getThemeMetaColor } from './contexts/Theme'
import './plausible'
import './worker'

import AppIcon from '/src/images/app.png'

import '/src/styles/root.css'

const Root = React.lazy(() => import('./components/Root'))

const Fallback = () => {
    return (
        <>
            <AppHeaderBoot logo={<img src={AppIcon} alt='' className='app-header-logo app-mono-icon'/>}/>
            <LoadingView/>
        </>
    )
}

// Resolve initial theme synchronously for Fallback Helmet
const bootTheme = getInitialResolvedTheme()

// Create root
const root = document.createElement('div')
// Append root
document.body.appendChild(root)
// Render root
ReactDOM.render((
    <BrowserRouter>
        <Helmet htmlAttributes={{ lang: 'en', 'data-theme': bootTheme }}>
            <meta name="theme-color" content={getThemeMetaColor(bootTheme)}/>
            <title>CADdrive — Playful 3D Brick CAD &amp; Variants</title>
            <link rel="icon" href={AppIcon}/>
        </Helmet>
        <React.Suspense fallback={<Fallback/>}>
            <Root/>
        </React.Suspense>
    </BrowserRouter>
), root)