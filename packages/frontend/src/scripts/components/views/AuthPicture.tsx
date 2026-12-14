import * as React from 'react'
import { Redirect } from 'react-router'

import { UserClient } from 'productboard-client'

import { AuthContext } from '../../contexts/Auth'
import { useModalRoute } from '../../hooks/useModalRoute'
import { DESKTOP } from '../../platform'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthPictureView = () => {

    const { modalLink, openModal } = useModalRoute()

    // REFS

    const fileInput = React.createRef<HTMLInputElement>()

    // CONTEXTS

    const { authContextUser, setAuthContextUser } = React.useContext(AuthContext)

    // STATES

    const [load, setLoad] = React.useState<boolean>(false)
    const [error, setError] = React.useState<string>()

    // FUNCTIONS

    async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
        if (load) {
            return
        }
        // TODO handle unmount!
        if (fileInput.current?.files && fileInput.current.files.length > 0) {
            try {
                event.preventDefault()
                setLoad(true)
                setError(undefined)
                const picture = fileInput.current.files[0]
                const user = await UserClient.updateUser(authContextUser.userId, { consent: authContextUser.consent, name: authContextUser.name, emailNotification: true }, picture)
                setAuthContextUser(user)
                openModal(DESKTOP ? '/auth/download' : '/auth/welcome')
            } catch (e) {
                setError('Action failed.')
                setLoad(false)
            }
        }
    }

    function handleUpload(event: React.UIEvent) {
        event.preventDefault()
        if (load) {
            return
        }
        fileInput.current?.click()
    }

    function handleSkip(event: React.UIEvent) {
        event.preventDefault()
        if (load) {
            return
        }
        openModal(DESKTOP ? '/auth/download' : '/auth/welcome')
    }

    return (
        authContextUser ? (
            <main className='view auth picture'>
                <div>
                    <div className='main center'>
                        <div>
                            <img src={AuthIcon} className='app-mono-icon'/>
                            <h5>Authentication process</h5>
                            <h1>Step 5: <span>Profile picture</span></h1>
                            <p>
                                Do you also want to upload a profile picture?
                                Profile pictures make collaboration more personal and more fun!
                            </p>
                            <div>
                                <input ref={fileInput} type="file" accept='image/jpeg, image/png, image/bmp, image/tiff, image/gif' className='auth-hidden-file' disabled={load} onChange={handleChange}/>
                                <button type='button' className='button fill lightgray' disabled={load} onClick={handleSkip}>Skip</button>
                                <button type='button' className='button fill red' disabled={load} onClick={handleUpload}>
                                    {load ? 'Loading ...' : 'Upload'}
                                </button>
                            </div>
                            {error && <p className='auth-error' role='alert'>{error}</p>}
                        </div>
                    </div>
                    <LegalFooter/>
                </div>
            </main>
        ) : (
            <Redirect to={modalLink('/auth/email')}/>
        )
    )
}