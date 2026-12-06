import * as React from 'react'
import { Helmet } from 'react-helmet'
import { Route, Switch, Redirect, useLocation } from 'react-router-dom'

import { AuthSession, CacheAPI, MqttAPI } from 'productboard-client'
import { CommentRead, IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead, VersionRead } from 'productboard-common'

import { AppHeader } from './layout/AppHeader'
import { ModalRouter } from './routers/ModalRouter'
import { LoadingView } from './views/Loading'
import { MissingView } from './views/Missing'
import { AuthContext } from '../contexts/Auth'
import { CommentContext } from '../contexts/Comment'
import { DisplayLocationContext } from '../contexts/DisplayLocation'
import { HeaderWorkbenchContext, useHeaderWorkbenchState } from '../contexts/HeaderWorkbench'
import { IssueContext } from '../contexts/Issue'
import { MemberContext } from '../contexts/Member'
import { MilestoneContext } from '../contexts/Milestone'
import { ProductContext } from '../contexts/Product'
import { getThemeMetaColor, ThemeProvider, useTheme } from '../contexts/Theme'
import { UserContext } from '../contexts/User'
import { VersionContext } from '../contexts/Version'
import {
    isModalRoute,
    ModalLocationState,
    resolveModalBackground
} from '../functions/routes'
import { useAsyncHistory } from '../hooks/history'
import { buildRootInitHistoryPlan } from '../hooks/navigation'

const AuthRouter = React.lazy(() => import('./routers/Auth'))
const ProductsRouter = React.lazy(() => import('./routers/Products'))
const UsersRouter = React.lazy(() => import('./routers/Users'))

const ThemeHelmet: React.FC = () => {
    const { resolvedTheme } = useTheme()
    return (
        <Helmet htmlAttributes={{ 'data-theme': resolvedTheme }}>
            <meta name="theme-color" content={getThemeMetaColor(resolvedTheme)}/>
        </Helmet>
    )
}

const Root = () => {

    const location = useLocation<ModalLocationState | undefined>()
    const { replace, push } = useAsyncHistory()
    const modalOpen = isModalRoute(location.pathname)
    const contentLocation = modalOpen ? resolveModalBackground(location) : location
    const displayLocation = React.useMemo(() => ({
        pathname: contentLocation.pathname,
        search: contentLocation.search || '',
        hash: contentLocation.hash || '',
        state: contentLocation.state
    }), [contentLocation])

    // STATES

    const [authContextToken, setAuthContextToken] = React.useState<string>()
    const [authContextUser, setAuthContextUser] = React.useState<UserRead>()
    const [contextUser, setContextUser] = React.useState<UserRead>(undefined)
    const [contextProduct, setContextProduct] = React.useState<ProductRead>()
    const [contextMember, setContextMember] = React.useState<MemberRead>()
    const [contextVersion, setContextVersion] = React.useState<VersionRead>()
    const [contextIssue, setContextIssue] = React.useState<IssueRead>()
    const [contextComment, setContextComment] = React.useState<CommentRead>()
    const [contextMilestone, setContextMilestone] = React.useState<MilestoneRead>()
    const [initialized, setInitialized] = React.useState(false)
    const headerWorkbench = useHeaderWorkbenchState()

    // EFFECTS

    React.useEffect(() => {
        if (initialized && location.pathname && !location.pathname.startsWith('/auth') && location.pathname !== '/') {
            sessionStorage.setItem('authReturnTo', `${location.pathname}${location.search}${location.hash}`)
        }
    }, [initialized, location.pathname, location.search, location.hash])

    React.useEffect(() => {
        return AuthSession.onSessionChanged(user => {
            setContextUser(prev => {
                if ((prev && !user) || (!prev && user) || (prev && user && prev.userId !== user.userId)) {
                    clear()
                }
                return user
            })
        })
    }, [])

    React.useEffect(() => {
        if (contextUser === undefined) return undefined
        if (initialized) return undefined

        const steps = buildRootInitHistoryPlan({
            pathname: location.pathname,
            search: location.search,
            hash: location.hash
        })

        let active = true
        void (async () => {
            for (const step of steps) {
                await (step.method === 'replace' ? replace(step.target) : push(step.target))
            }
            if (active) {
                setInitialized(true)
            }
        })()

        return () => {
            active = false
        }
    }, [contextUser])

    // FUNCTIONS

    function intercept(newContextUser: UserRead) {
        if (contextUser && newContextUser) {
            if (contextUser.userId != newContextUser.userId) {
                clear()
            }
        } else if (contextUser) {
            clear()
        } else if (newContextUser) {
            clear()
        }
        setContextUser(newContextUser)
    }

    function clear() {
        // TODO check order!
        CacheAPI.clear()
        MqttAPI.clear()
    }

    // RETURN

    return (
        <ThemeProvider>
            <ThemeHelmet/>
            <AuthContext.Provider value={{ authContextToken, setAuthContextToken, authContextUser, setAuthContextUser }}>
            <UserContext.Provider value={{ contextUser, setContextUser: intercept }}>
                <ProductContext.Provider value={{ contextProduct, setContextProduct }}>
                    <MemberContext.Provider value={{ contextMember, setContextMember }}>
                        <VersionContext.Provider value={{ contextVersion, setContextVersion }}>
                            <IssueContext.Provider value={{ contextIssue, setContextIssue }}>
                                <CommentContext.Provider value={{ contextComment, setContextComment }}>
                                    <MilestoneContext.Provider value={{ contextMilestone, setContextMilestone }}>
                                        <DisplayLocationContext.Provider value={displayLocation}>
                                            <HeaderWorkbenchContext.Provider value={headerWorkbench}>
                                                <AppHeader/>
                                                {initialized ? (
                                                    <React.Suspense fallback={<LoadingView/>}>
                                                        <Switch location={displayLocation}>
                                                            <Route path="/auth" component={AuthRouter}/>
                                                            <Route path="/users" component={UsersRouter}/>
                                                            <Route path="/products" component={ProductsRouter}/>
                                                            <Redirect
                                                                path="/"
                                                                exact
                                                                to={{
                                                                    pathname: '/products',
                                                                    search: displayLocation.search,
                                                                    hash: displayLocation.hash
                                                                }}
                                                                push={false}
                                                            />
                                                            <Route component={MissingView}/>
                                                        </Switch>
                                                    </React.Suspense>
                                                ) : (
                                                    <LoadingView/>
                                                )}
                                                {initialized && modalOpen && <ModalRouter/>}
                                            </HeaderWorkbenchContext.Provider>
                                        </DisplayLocationContext.Provider>
                                    </MilestoneContext.Provider>
                                </CommentContext.Provider>
                            </IssueContext.Provider>
                        </VersionContext.Provider>
                    </MemberContext.Provider>
                </ProductContext.Provider>
            </UserContext.Provider>
        </AuthContext.Provider>
        </ThemeProvider>
    )
}

export default Root