import * as React from 'react'
import { Redirect } from 'react-router'

import { TokenClient } from 'productboard-client'

import { AuthContext } from '../../contexts/Auth'
import { UserContext } from '../../contexts/User'
import { useAsyncHistory } from '../../hooks/history'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthCodeView = () => {
    
    const { replace } = useAsyncHistory()

    // REFS

    const inputRef = React.useRef<HTMLInputElement>()

    // CONTEXTS

    const { authContextToken, setAuthContextUser } = React.useContext(AuthContext)
    const { setContextUser } = React.useContext(UserContext)

    // STATES

    const [code, setCode] = React.useState<string>('')

    const [load, setLoad] = React.useState<boolean>(false)
    const [error, setError] = React.useState<string>()

    // EFFECTS

    React.useEffect(() => {
        inputRef.current?.focus()
    }, [])

    // EVENTS

    async function handleSubmit(event: React.UIEvent) {
        // TODO handle unmount!
        try {
            event.preventDefault()
            setLoad(true)
            setError(undefined)
            const token = await TokenClient.activateToken(authContextToken, { code })
            const user = token.user
            if (!user) {
                throw new Error('Missing user profile')
            }
            if (!user.consent || !user.name) {
                setAuthContextUser(user)
                setLoad(false)
                await replace('/auth/consent')
            } else {
                setContextUser(user)
                setLoad(false)
                const returnTo = sessionStorage.getItem('authReturnTo')
                sessionStorage.removeItem('authReturnTo')
                await replace(returnTo && !returnTo.startsWith('/auth') ? returnTo : '/products')
            }
        } catch (e) {
            setError('Action failed.')
            setLoad(false)
        }
    }

    return (
        authContextToken ? (
            <main className="view auth code">
                <div>
                    <div className='main center'>
                        <div>
                            <img src={AuthIcon}/>
                            <h5>Authentication process</h5>
                            <h1>Step 2: <span>Verification code</span></h1>
                            <p>
                                Please check your <strong>email inbox</strong>.
                                You should find your <strong>verification code</strong> there.
                                Then enter your code below and press <strong>next</strong>.
                            </p>
                            <div>
                                <input ref={inputRef} className='button fill lightgray' type="text" placeholder='Your verification code' minLength={6} maxLength={6} value={code} onKeyUp={event => event.key == 'Enter' && handleSubmit(event)} onChange={event => setCode(event.currentTarget.value)}/>
                                <button className='button fill red' onClick={handleSubmit}>
                                    {load ? 'Loading ...' : 'Next'}
                                </button>
                            </div>
                            {error && <p style={{color: 'var(--red)'}}>{error}</p>}
                        </div>
                    </div>
                    <LegalFooter/>
                </div>
            </main>
        ) : (
            <Redirect to="/auth/email"/>
        )
    )
}