import * as React from 'react'

import { TokenClient } from 'productboard-client'

import { AuthContext } from '../../contexts/Auth'
import { useModalRoute } from '../../hooks/useModalRoute'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthEmailView = () => {

    const { openModal } = useModalRoute()

    // REFS

    const inputRef = React.useRef<HTMLInputElement>()

    // CONTEXTS

    const { setAuthContextToken } = React.useContext(AuthContext)

    // STATES

    const [email, setEmail] = React.useState<string>('')
    const [load, setLoad] = React.useState<boolean>(false)
    const [error, setError] = React.useState<string>()

    // EFFECTS

    React.useEffect(() => {
        inputRef.current?.focus()
    }, [])

    // EVENTS

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (load) {
            return
        }
        // TODO handle unmount!
        try {
            setLoad(true)
            setError(undefined)
            const token = await TokenClient.createToken({ email })
            setAuthContextToken(token.tokenId)
            setLoad(false)
            openModal('/auth/code')
        } catch (e) {
            setError('Action failed.')
            setLoad(false)
        }
    }

    return (
        <main className="view auth email">
            <div>
                <div className='main center'>
                    <div>
                        <img src={AuthIcon} className='app-mono-icon'/>
                        <h5>Authentication process</h5>
                        <h1>Step 1: <span>Email address</span></h1>
                        <p>
                            Please enter your <strong>email address</strong> and press <strong>next</strong>.
                            Then we will send you a <strong>verification code</strong> to sign up/in.
                        </p>
                        <form onSubmit={handleSubmit}>
                            <input ref={inputRef} className='button fill lightgray' type="email" placeholder='Your email address' disabled={load} value={email} onChange={event => setEmail(event.currentTarget.value)}/>
                            <button type='submit' className='button fill red' disabled={load}>
                                {load ? 'Loading ...' : 'Next'}
                            </button>
                        </form>
                        <p className='auth-gdpr-notice'>
                            We process your email solely for login and account security (<a href='https://caddrive.org/en/privacy/' target='_blank' rel='noopener noreferrer'>Privacy Policy</a>, <a href='https://caddrive.org/en/terms/' target='_blank' rel='noopener noreferrer'>Terms</a>).
                        </p>
                        {error && <p className='auth-error' role='alert'>{error}</p>}
                    </div>
                </div>
                <LegalFooter/>
            </div>
        </main>
    )
}