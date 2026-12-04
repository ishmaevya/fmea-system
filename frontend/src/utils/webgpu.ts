export interface WebGpuAdapterInfo {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
}

export interface WebGpuSupport {
  supported: boolean;
  adapterAvailable: boolean;
  reason?: string;
  adapter?: WebGpuAdapterInfo;
}

function getAdapterLabel(info: GPUAdapterInfo): string {
  return [info.description, info.vendor, info.architecture, info.device]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" / ");
}

export async function checkWebGpuSupport(): Promise<WebGpuSupport> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) {
    return {
      supported: false,
      adapterAvailable: false,
      reason:
        "WebGPU недоступен в этом браузере. Используйте Chrome или Edge 113+.",
    };
  }

  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      supported: false,
      adapterAvailable: false,
      reason:
        "WebGPU требует защищённый контекст (HTTPS или localhost).",
    };
  }

  try {
    const adapter = await navigator.gpu.requestAdapter();

    if (!adapter) {
      return {
        supported: true,
        adapterAvailable: false,
        reason:
          "WebGPU есть в браузере, но подходящий GPU-адаптер не найден.",
      };
    }

    return {
      supported: true,
      adapterAvailable: true,
      adapter: {
        vendor: adapter.info.vendor,
        architecture: adapter.info.architecture,
        device: adapter.info.device,
        description:
          getAdapterLabel(adapter.info) || "GPU-адаптер WebGPU",
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBufferBindingSize:
          adapter.limits.maxStorageBufferBindingSize,
      },
    };
  } catch (error) {
    return {
      supported: true,
      adapterAvailable: false,
      reason:
        error instanceof Error
          ? error.message
          : "Не удалось запросить GPU-адаптер WebGPU.",
    };
  }
}
