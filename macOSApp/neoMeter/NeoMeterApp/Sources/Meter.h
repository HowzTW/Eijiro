#include <stdint.h>
typedef struct { int pid; uint64_t stamp, time, bytes; char name[128]; } Row;
typedef struct {uint64_t busy,total,ram,used,swap,outs;int pressure;} Stats;
int sample(Stats *s, Row *r,int cap);
