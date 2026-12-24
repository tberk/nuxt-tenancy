<!-- Overrides the Docus social image for the landing page: the peaks, each tenant's with its host. -->
<script lang="ts" setup>
const { title, description } = defineProps<{ title?: string, description?: string }>()

const hills = [
  { d: hillPath(1.2, 250, 60), viewBox: '0 0 1440 560', height: 205, color: '#c3e6d4' },
  { d: hillPath(3.4, 270, 50), viewBox: '500 0 1440 560', height: 160, color: '#e4f4ec' },
  { d: hillPath(2.2, 280, 40), viewBox: '200 0 1440 560', height: 104, color: '#ffffff' },
]
const hosts = [
  { name: 'acme.example.com', color: '#f43f5e', left: 930, top: 196 },
  { name: 'globex.io', color: '#3b82f6', left: 632, top: 282 },
  { name: 'hooli.example.com', color: '#f59e0b', left: 912, top: 480 },
]
</script>

<template>
  <div
    class="relative flex w-full h-full overflow-hidden bg-[#dcf1e6] text-[#0e241b]"
    style="font-family: Figtree"
  >
    <AppPeaks
      class="absolute left-[560px] top-[140px]"
      :width="760"
      :height="440"
      :peaks="[
        { color: 'red', x: 470, height: 330, halfWidth: 215 },
        { color: 'blue', x: 150, height: 250, halfWidth: 175 },
        { color: 'amber', x: 600, height: 215, halfWidth: 165 },
        { color: 'green', x: 310, height: 410, halfWidth: 255 },
      ]"
    />
    <svg
      v-for="hill in hills"
      :key="hill.color"
      class="absolute left-0 bottom-0"
      :viewBox="hill.viewBox"
      preserveAspectRatio="none"
      width="1200"
      :height="hill.height"
    >
      <path
        :d="hill.d"
        :fill="hill.color"
      />
    </svg>
    <div
      v-for="host in hosts"
      :key="host.name"
      class="absolute flex items-center h-[50px] px-[20px] rounded-[25px] bg-white text-[20px] font-medium"
      :style="{ left: `${host.left}px`, top: `${host.top}px`, fontFamily: 'JetBrains Mono' }"
    >
      <div
        class="w-[12px] h-[12px] mr-[12px] rounded-full"
        :style="{ backgroundColor: host.color }"
      />
      {{ host.name }}
    </div>

    <div class="absolute left-[72px] top-[60px] flex flex-col w-[560px]">
      <div class="flex items-center mb-[28px]">
        <AppLogoMark class="w-[48px] h-[48px] mr-[14px]" />
        <div class="flex text-[34px] font-bold leading-none tracking-[-0.025em]">
          <span class="text-[#465c51] mr-[8px]">Nuxt</span>Tenancy
        </div>
      </div>
      <h1
        v-if="title"
        class="m-0 mb-[28px] text-[82px] font-bold leading-none tracking-[-0.035em]"
      >
        {{ title.slice(0, 60) }}
      </h1>
      <p
        v-if="description"
        class="m-0 w-[500px] text-[26px] font-medium leading-[1.38] text-[#344a3f]"
      >
        {{ description }}
      </p>
    </div>
  </div>
</template>
