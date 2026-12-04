import * as React from 'react'

import { PartIcon } from '../icons/EditorIcons'

export interface AppHeaderBootProps {
    logo?: React.ReactNode
}

export const AppHeaderBoot: React.FC<AppHeaderBootProps> = ({ logo }) => {
    return (
        <header className='app-header app-header-boot'>
            <div className='app-header-row'>
                <div className='app-header-left'>
                    <div className='app-header-leading-slot'>
                        <span className='app-header-icon-btn app-header-logo-slot'>
                            {logo || <PartIcon size={20} className='app-header-logo'/>}
                        </span>
                    </div>
                    <span className='app-header-brand'>
                        <span className='app-header-brand-text'>CADdrive</span>
                    </span>
                </div>
            </div>
        </header>
    )
}
