import * as React from 'react'

import AppIcon from '/src/images/app.png'

export const PageHeaderBoot = () => {
    return (
        <header className='page'>
            <div>
                <span>
                    <a>
                        <img src={AppIcon} className='icon small'/>
                        <span>CAD</span>
                        <span>drive</span>
                        <span>Playful 3D brick CAD — build, test &amp; mix variants</span>
                    </a>
                </span>
            </div>
        </header>
    )
    
}