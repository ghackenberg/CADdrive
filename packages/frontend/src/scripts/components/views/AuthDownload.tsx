import * as React from 'react'
import { Redirect } from 'react-router'

import { AuthContext } from '../../contexts/Auth'
import { useModalRoute } from '../../hooks/useModalRoute'
import { DESKTOP, LINUX, MAC, WINDOWS } from '../../platform'
import { NoticeDialog } from '../modal/NoticeDialog'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthDownloadView = () => {

    const { modalLink, openModal } = useModalRoute()

    // CONTEXTS

    const { authContextUser } = React.useContext(AuthContext)

    // STATES

    const [unsupportedOpen, setUnsupportedOpen] = React.useState<boolean>(false)

    // FUNCTIONS

    async function handleDownload(event: React.UIEvent) {
        event.preventDefault()
        if (WINDOWS) {
            window.open('https://www.leocad.org/', '_blank') // TODO Download URL
        } else if (MAC) {
            window.open('https://www.leocad.org/', '_blank') // TODO Download URL
        } else if (LINUX) {
            window.open('https://www.leocad.org/', '_blank') // TODO Download URL
        } else {
            setUnsupportedOpen(true)
            return
        }
        openModal('/auth/welcome')
    }

    function handleSkip(event: React.UIEvent) {
        event.preventDefault()
        openModal('/auth/welcome')
    }

    return (
        authContextUser && DESKTOP ? (
            <main className='view auth download'>
                <div>
                    <div className='main center'>
                        <div>
                            <img src={AuthIcon} className='app-mono-icon'/>
                            <h5>Authentication process</h5>
                            <h1>Step 6: <span>Desktop tool</span></h1>
                            <p>
                                You want to create your <strong>own LDraw&trade; models</strong>?
                                We suggest using <strong>LeoCAD with CADdrive</strong> for desktop!
                            </p>
                            <div>
                                <button type='button' className='button fill lightgray' onClick={handleSkip}>Skip</button>
                                <button type='button' className='button fill red' onClick={handleDownload}>Download</button>
                            </div>
                        </div>
                    </div>
                    <LegalFooter/>
                </div>
                <NoticeDialog
                    open={unsupportedOpen}
                    onClose={() => {
                        setUnsupportedOpen(false)
                        openModal('/auth/welcome')
                    }}
                    tone='info'
                    title='Platform not supported yet'
                    message='We do not support your platform yet!'
                    buttonLabel='Continue'
                />
            </main>
        ) : (
            <Redirect to={modalLink('/auth/email')}/>
        )
    )
}