<!--
  The nuxt-tenancy mark: the app's peak (green) in front of its tenants' peaks.
  Same shapes as public/favicon.svg. The masks cut a gap around the peak in front,
  so the mark works on any background.
-->
<script setup lang="ts">
const id = useId()
</script>

<template>
  <svg
    viewBox="0 1.5 64 64"
    aria-hidden="true"
  >
    <defs>
      <mask
        :id="`${id}-app`"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="64"
        height="66"
      >
        <rect
          width="64"
          height="66"
          fill="#fff"
        />
        <path
          d="M10 52 28 15l18 37z"
          stroke="#000"
          stroke-width="10"
          stroke-linejoin="round"
        />
      </mask>
      <mask
        :id="`${id}-tenant`"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="64"
        height="66"
      >
        <rect
          width="64"
          height="66"
          fill="#fff"
        />
        <path
          d="M42 52l9-16 9 16z"
          stroke="#000"
          stroke-width="10"
          stroke-linejoin="round"
        />
      </mask>
    </defs>
    <g
      stroke-width="5"
      stroke-linejoin="round"
    >
      <g :mask="`url(#${id}-app)`">
        <path
          d="M5 52l9-15 9 15z"
          fill="#3b82f6"
          stroke="#3b82f6"
        />
        <path
          d="M28 52l14-27 14 27z"
          fill="#f43f5e"
          stroke="#f43f5e"
          :mask="`url(#${id}-tenant)`"
        />
        <path
          d="M42 52l9-16 9 16z"
          fill="#f59e0b"
          stroke="#f59e0b"
        />
      </g>
      <path
        d="M10 52 28 15l18 37z"
        fill="#00dc82"
        stroke="#00dc82"
      />
    </g>
  </svg>
</template>
