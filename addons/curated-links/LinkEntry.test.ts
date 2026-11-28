import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LinkEntry from './LinkEntry.vue'
import type { LinkItem } from './model'
import type { PageDetails } from './browser'

const link: LinkItem = {
  id: 'reference', name: '', url: 'https://example.com/reference', listId: null,
}
const details: PageDetails = {
  title: 'Reference documentation', faviconUrl: 'chrome-extension://frogpond/_favicon/?pageUrl=https%3A%2F%2Fexample.com%2Freference&size=32',
}

describe('curated link entry', () => {
  it('prefers the custom name, then the visited page title, then the link address', async () => {
    const view = mount(LinkEntry, { props: { link: { ...link, name: 'My reference' }, details, managing: false } })
    expect(view.text()).toBe('My reference')
    expect(view.get('a').attributes()).toMatchObject({
      href: link.url, target: '_blank', rel: 'noopener noreferrer',
    })

    await view.setProps({ link })
    expect(view.text()).toBe('Reference documentation')
    await view.setProps({ details: undefined })
    expect(view.text()).toBe(link.url)
    expect(view.find('img').exists()).toBe(false)
    expect(view.get('svg.cl-placeholder').attributes()).toMatchObject({ 'aria-hidden': 'true', focusable: 'false' })
    view.unmount()
  })

  it('keeps a custom display name for an unvisited page with a placeholder favicon', () => {
    const view = mount(LinkEntry, { props: { link: { ...link, name: 'Read later' }, managing: false } })
    expect(view.text()).toBe('Read later')
    expect(view.find('img').exists()).toBe(false)
    expect(view.find('.cl-placeholder').exists()).toBe(true)
    view.unmount()
  })

  it('falls back when a favicon cannot load and retries when its source changes', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    expect(view.get('img').attributes()).toMatchObject({ src: details.faviconUrl, alt: '' })
    await view.get('img').trigger('error')
    expect(view.find('img').exists()).toBe(false)
    expect(view.find('.cl-placeholder').exists()).toBe(true)
    expect(view.text()).toBe(details.title)

    const nextDetails = { ...details, faviconUrl: `${details.faviconUrl}&revision=2` }
    await view.setProps({ details: nextDetails })
    expect(view.get('img').attributes('src')).toBe(nextDetails.faviconUrl)
    expect(view.find('.cl-placeholder').exists()).toBe(false)
    view.unmount()
  })

  it('offers editing only while managing links and identifies the displayed link', async () => {
    const view = mount(LinkEntry, { props: { link, details, managing: false } })
    expect(view.find('button').exists()).toBe(false)
    await view.setProps({ managing: true })
    const edit = view.get('button[aria-label="Edit Reference documentation"]')
    await edit.trigger('click')
    expect(view.emitted('edit')).toHaveLength(1)
    view.unmount()
  })
})
