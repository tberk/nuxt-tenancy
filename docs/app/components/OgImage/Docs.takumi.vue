<!-- Overrides the Docus social image for docs pages: the title over the peaks. -->
<script lang="ts" setup>
const { title = '', description, headline } = defineProps<{ title?: string, description?: string, headline?: string }>()

const hills = [
  { d: hillPath(1.2, 250, 60), viewBox: '0 0 1440 560', height: 190, color: '#c3e6d4' },
  { d: hillPath(3.4, 270, 50), viewBox: '500 0 1440 560', height: 158, color: '#e4f4ec' },
  { d: hillPath(2.2, 230, 26), viewBox: '200 0 1440 560', height: 150, color: '#ffffff' },
]
const titleSize = title.length > 40 ? 60 : title.length > 30 ? 70 : 82
</script>

<template>
  <div
    class="relative flex w-full h-full overflow-hidden bg-[#dcf1e6] text-[#0e241b]"
    style="font-family: Figtree"
  >
    <AppPeaks
      class="absolute left-[730px] top-[330px]"
      :width="500"
      :height="250"
      :peaks="[
        { color: 'red', x: 300, height: 190, halfWidth: 125 },
        { color: 'blue', x: 95, height: 140, halfWidth: 95 },
        { color: 'amber', x: 390, height: 125, halfWidth: 95 },
        { color: 'green', x: 200, height: 240, halfWidth: 150 },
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

    <div class="absolute left-[72px] top-[64px] flex flex-col w-[770px]">
      <p
        v-if="headline"
        class="m-0 mb-[18px] text-[28px] font-semibold leading-[1.2] text-[#00704a]"
      >
        {{ headline }}
      </p>
      <h1
        v-if="title"
        class="m-0 mb-[24px] font-bold leading-[1.02] tracking-[-0.035em]"
        :style="{ fontSize: `${titleSize}px` }"
      >
        {{ title.slice(0, 60) }}
      </h1>
      <p
        v-if="description"
        class="m-0 w-[640px] text-[28px] font-medium leading-[1.38] text-[#344a3f]"
      >
        {{ description }}
      </p>
    </div>

    <div class="absolute left-[72px] bottom-[30px] flex items-center">
      <AppLogoMark class="w-[46px] h-[46px] mr-[14px]" />
      <div class="flex text-[34px] font-bold leading-none tracking-[-0.025em]">
        <span class="text-[#465c51] mr-[8px]">Nuxt</span>Tenancy
      </div>
    </div>
  </div>
</template>
