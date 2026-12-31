<script setup lang="ts">
import NoticeHost from '@/components/common/NoticeHost.vue'
import ModalHost from '@/components/common/ModalHost.vue'
</script>

<template>
  <div id="app">
    <router-view />
    <NoticeHost />
    <ModalHost />
  </div>
</template>
