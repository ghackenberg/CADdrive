import * as React from 'react'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { useAsyncHistory } from '../../hooks/history'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'

export type ProductFooterItem = {
    hash: string
    text: string
    image: string
}

export const ProductFooter = (props: { items: ProductFooterItem[] }) => {

    // HISTORY

    const { push, replace } = useAsyncHistory()

    // LOCATION

    const { pathname, search, hash } = useDisplayLocation()

    // CONSTANTS

    const items = props.items
    const normalizedHash = hash || ''
    const baseUrl = `${pathname}${search}`

    const tabItems: SignatureTabItem[] = items.map((item, index) => {
        const itemHash = item.hash || ''
        return {
            id: itemHash || `base-${index}`,
            label: item.text,
            icon: <img src={item.image} className='icon small app-mono-icon' alt=''/>,
            href: `${baseUrl}${itemHash}`,
            active: normalizedHash === itemHash
        }
    })
    const activeTab = tabItems.find(item => item.active)

    // FUNCTIONS

    async function handleLinkClick(event: React.MouseEvent<HTMLElement>, item: SignatureTabItem) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
            return
        }
        event.preventDefault()
        const targetIndex = tabItems.findIndex(entry => entry.id === item.id)
        const targetItem = targetIndex >= 0 ? items[targetIndex] : undefined
        const targetHash = targetItem?.hash || ''
        if (normalizedHash === targetHash) {
            return
        }
        if (!normalizedHash) {
            if (targetHash) {
                await push(`${baseUrl}${targetHash}`)
            }
        } else if (targetHash) {
            await replace(`${baseUrl}${targetHash}`)
        } else {
            await replace(baseUrl)
        }
    }

    return (
        <footer className='page'>
            <SignatureTabs
                idPrefix='product-footer'
                mode='nav'
                variant='bottom-bar'
                overflow='scroll'
                ariaLabel='View switcher'
                items={tabItems}
                activeId={activeTab?.id}
                activeTabClassName='active'
                onLinkClick={(event, item) => {
                    void handleLinkClick(event, item)
                }}
            />
        </footer>
    )
}
