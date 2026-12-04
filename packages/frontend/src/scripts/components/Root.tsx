import * as React from 'react'
import { Route, Switch, Redirect, useLocation } from 'react-router-dom'

import { AuthSession, CacheAPI, MqttAPI } from 'productboard-client'
import { CommentRead, IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead, VersionRead } from 'productboard-common'

import { isFullscreenWorkbenchPath } from './layout/BorderLayout'
import { PageHeaderRoot } from './snippets/PageHeaderRoot'
import { LoadingView } from './views/Loading'
import { MissingView } from './views/Missing'
import { AuthContext } from '../contexts/Auth'
import { CommentContext } from '../contexts/Comment'
import { IssueContext } from '../contexts/Issue'
import { MemberContext } from '../contexts/Member'
import { MilestoneContext } from '../contexts/Milestone'
import { ProductContext } from '../contexts/Product'
import { UserContext } from '../contexts/User'
import { VersionContext } from '../contexts/Version'
import { useAsyncHistory } from '../hooks/history'
import { AUTH_0, AUTH_1, PRODUCTS_1, PRODUCTS_2, PRODUCTS_3, PRODUCTS_4, PRODUCTS_5, PRODUCTS_6, USERS_0, USERS_1, USERS_2 } from '../pattern'

const AuthRouter = React.lazy(() => import('./routers/Auth'))
const ProductsRouter = React.lazy(() => import('./routers/Products'))
const UsersRouter = React.lazy(() => import('./routers/Users'))

const Root = () => {
    
    const { pathname, search, hash } = useLocation()
    const { replace, push } = useAsyncHistory()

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

    // EFFECTS

    React.useEffect(() => {
        if (initialized && pathname && !pathname.startsWith('/auth') && pathname !== '/') {
            sessionStorage.setItem('authReturnTo', `${pathname}${search}${hash}`)
        }
    }, [initialized, pathname, search, hash])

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
        if (contextUser === undefined) return
        if (initialized) return

        const path = pathname
        
        const auth1 = AUTH_1.exec(path)
        const auth0 = AUTH_0.exec(path)
        
        const users2 = USERS_2.exec(path)
        const users1 = USERS_1.exec(path)
        const users0 = USERS_0.exec(path)
        
        const products6 = PRODUCTS_6.exec(path)
        const products5 = PRODUCTS_5.exec(path)
        const products4 = PRODUCTS_4.exec(path)
        const products3 = PRODUCTS_3.exec(path)
        const products2 = PRODUCTS_2.exec(path)
        const products1 = PRODUCTS_1.exec(path)

        if (auth1) {
            replace('/products').
                then(() => push(`/auth/email`)).
                then(() => setInitialized(true))
        } else if (auth0) {
            replace('/products').
                then(() => push('/auth')).
                then(() => setInitialized(true))
        } else if (users2) {
            replace('/products').
                then(() => push(`/users/${users2[1]}/${users2[2]}`)).
                then(() => setInitialized(true))
        } else if (users1) {
            replace('/products').
                then(() => push(`/users/${users1[1]}`)).
                then(() => setInitialized(true))
        } else if (users0) {
            replace('/products').
                then(() => push('/users')).
                then(() => setInitialized(true))
        } else if (products6) {
            if (products6[4] == 'issues' && products6[5] != 'new' && products6[6] == 'settings') {
                replace('/products').
                    then(() => push(`/products/${products6[1]}/${products6[2]}`)).
                    then(() => push(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}`)).
                    then(() => push(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}/${products6[5]}/comments`)).
                    then(() => push(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}/${products6[5]}/${products6[6]}${search}${hash}`)).
                    then(() => setInitialized(true))
            } else {
                replace('/products').
                    then(() => push(`/products/${products6[1]}/${products6[2]}`)).
                    then(() => push(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}`)).
                    then(() => push(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}/${products6[5]}/${products6[6]}${search}${hash}`)).
                    then(() => setInitialized(true))
            }
        } else if (products5) {
            replace('/products').
                then(() => push(`/products/${products5[1]}/${products5[2]}`)).
                then(() => push(`/products/${products5[1]}/${products5[2]}/${products5[3]}/${products5[4]}`)).
                then(() => push(`/products/${products5[1]}/${products5[2]}/${products5[3]}/${products5[4]}/${products5[5]}${search}${hash}`)).
                then(() => setInitialized(true))
        } else if (products4) {
            if (products4[2] == 'issues' && products4[3] != 'new' && products4[4] == 'settings') {
                replace('/products').
                    then(() => push(`/products/${products4[1]}/${products4[2]}`)).
                    then(() => push(`/products/${products4[1]}/${products4[2]}/${products4[3]}/comments`)).
                    then(() => push(`/products/${products4[1]}/${products4[2]}/${products4[3]}/${products4[4]}${search}${hash}`)).
                    then(() => setInitialized(true))
            } else {
                replace('/products').
                    then(() => push(`/products/${products4[1]}/${products4[2]}`)).
                    then(() => push(`/products/${products4[1]}/${products4[2]}/${products4[3]}/${products4[4]}${search}${hash}`)).
                    then(() => setInitialized(true))
            }
        } else if (products3) {
            replace('/products').
                then(() => push(`/products/${products3[1]}/${products3[2]}`)).
                then(() => push(`/products/${products3[1]}/${products3[2]}/${products3[3]}${search}${hash}`)).
                then(() => setInitialized(true))
        } else if (products2) {
            replace('/products').
                then(() => push(`/products/${products2[1]}/${products2[2]}${search}${hash}`)).
                then(() => setInitialized(true))
        } else if (products1) {
            replace('/products').
                then(() => push(`/products/${products1[1]}${search}${hash}`)).
                then(() => setInitialized(true))
        } else {
            replace(path === '/' || path === '/products' ? `/products${search}${hash}` : '/products').
                then(() => setInitialized(true))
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
        <AuthContext.Provider value={{ authContextToken, setAuthContextToken, authContextUser, setAuthContextUser }}>
            <UserContext.Provider value={{ contextUser, setContextUser: intercept }}>
                <ProductContext.Provider value={{ contextProduct, setContextProduct }}>
                    <MemberContext.Provider value={{ contextMember, setContextMember }}>
                        <VersionContext.Provider value={{ contextVersion, setContextVersion }}>
                            <IssueContext.Provider value={{ contextIssue, setContextIssue }}>
                                <CommentContext.Provider value={{ contextComment, setContextComment }}>
                                    <MilestoneContext.Provider value={{ contextMilestone, setContextMilestone }}>
                                        {!isFullscreenWorkbenchPath(pathname) && <PageHeaderRoot/>}
                                        {initialized ? (
                                            <React.Suspense fallback={<LoadingView/>}>
                                                <Switch>
                                                    <Route path="/auth" component={AuthRouter}/>
                                                    <Route path="/users" component={UsersRouter}/>
                                                    <Route path="/products" component={ProductsRouter}/>
                                                    <Redirect path="/" exact to="/products" push={false}/>
                                                    <Route component={MissingView}/>
                                                </Switch>
                                            </React.Suspense>
                                        ) : (
                                            <LoadingView/>
                                        )}
                                    </MilestoneContext.Provider>
                                </CommentContext.Provider>
                            </IssueContext.Provider>
                        </VersionContext.Provider>
                    </MemberContext.Provider>
                </ProductContext.Provider>
            </UserContext.Provider>
        </AuthContext.Provider>
    )
}

export default Root