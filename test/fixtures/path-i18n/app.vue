<script setup lang="ts">
const tenant = useTenant()
const { locale } = useI18n()
const localePath = useLocalePath()
const switchLocalePath = useSwitchLocalePath()
const head = useLocaleHead()
useHead(() => ({ htmlAttrs: head.value.htmlAttrs, link: head.value.link, meta: head.value.meta }))
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="locale">
      {{ locale }}
    </p>
    <NuxtLink
      id="about-link"
      :to="localePath('/about')"
    >{{ $t('about') }}</NuxtLink>
    <NuxtLink
      id="home-link"
      :to="localePath('/')"
    >Home</NuxtLink>
    <NuxtLink
      id="switch-link"
      :to="switchLocalePath(locale === 'en' ? 'de' : 'en')"
    >Switch</NuxtLink>
    <NuxtPage />
  </div>
</template>
