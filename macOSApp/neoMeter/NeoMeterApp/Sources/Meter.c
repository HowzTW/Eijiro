#include <mach/mach_time.h>
#include "Meter.h"
#include <mach/mach.h>
#include <sys/sysctl.h>
#include <libproc.h>
#include <sys/resource.h>
int sample(Stats *s,Row *r,int cap){
 static mach_timebase_info_data_t tb={0};if(!tb.denom)mach_timebase_info(&tb);
 static mach_port_t host=0;
 if(!host)host=mach_host_self();
 host_cpu_load_info_data_t c={0};mach_msg_type_number_t n=HOST_CPU_LOAD_INFO_COUNT;
 if(host_statistics(host,HOST_CPU_LOAD_INFO,(host_info_t)&c,&n))return -1;
 s->busy=(uint64_t)c.cpu_ticks[0]+c.cpu_ticks[1]+c.cpu_ticks[3];s->total=s->busy+c.cpu_ticks[2];
 vm_statistics64_data_t v={0};n=HOST_VM_INFO64_COUNT;
 if(host_statistics64(host,HOST_VM_INFO64,(host_info64_t)&v,&n))return -1;
 size_t z=8;sysctlbyname("hw.memsize",&s->ram,&z,0,0);
 s->used=((uint64_t)v.internal_page_count-v.purgeable_count+v.wire_count+v.compressor_page_count)*vm_page_size;
 s->outs=v.swapouts*vm_page_size;
 struct xsw_usage x={0};z=sizeof x;if(!sysctlbyname("vm.swapusage",&x,&z,0,0))s->swap=x.xsu_used;
 z=sizeof(int);sysctlbyname("kern.memorystatus_vm_pressure_level",&s->pressure,&z,0,0);
 int ids[4096],count=proc_listallpids(ids,sizeof ids),j=0;
 for(int i=0;i<count&&i<4096&&j<cap;i++){
 struct rusage_info_v2 u;
 if(ids[i]<=0||proc_pid_rusage(ids[i],RUSAGE_INFO_V2,(rusage_info_t*)&u))continue;
 Row *a=r+j++;a->pid=ids[i];a->stamp=u.ri_proc_start_abstime;a->time=(uint64_t)((__uint128_t)(u.ri_user_time+u.ri_system_time)*tb.numer/tb.denom);a->bytes=u.ri_phys_footprint;
 if(!proc_name(ids[i],a->name,128))a->name[0]=0;
 }return j;
}

#include <unistd.h>
#include <string.h>

// Only accept the current user's Apple ControlCenter executable.
uint64_t center_start(int pid) {
    char path[PROC_PIDPATHINFO_MAXSIZE];
    struct proc_bsdinfo info;
    if (pid <= 1 || proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info)
        || info.pbi_uid != getuid() || proc_pidpath(pid, path, sizeof(path)) <= 0
        || strcmp(path, "/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter") != 0)
        return 0;
    return info.pbi_start_tvsec * 1000000ULL + info.pbi_start_tvusec;
}
