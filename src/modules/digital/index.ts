/**
 * Digital Modulation and Signal Conversion Modules: 3.1 to 3.8
 */

import { Module3_1_Sampling } from './Module3_1_Sampling';
import { Module3_2_PulseModulation } from './Module3_2_PulseModulation';
import { Module3_3_QuantizationPCM } from './Module3_3_QuantizationPCM';
import { Module3_4_LineCoding } from './Module3_4_LineCoding';
import { Module3_5_IQConstellation } from './Module3_5_IQConstellation';
import { Module3_6_BinaryPassband } from './Module3_6_BinaryPassband';
import { Module3_7_MaryPassband } from './Module3_7_MaryPassband';
import { Module3_8_QpskQam } from './Module3_8_QpskQam';

export {
  Module3_1_Sampling,
  Module3_2_PulseModulation,
  Module3_3_QuantizationPCM,
  Module3_4_LineCoding,
  Module3_5_IQConstellation,
  Module3_6_BinaryPassband,
  Module3_7_MaryPassband,
  Module3_8_QpskQam,
};

export const DIGITAL_MODULE_COMPONENTS = {
  'sampling': Module3_1_Sampling,
  '3.1': Module3_1_Sampling,
  '01': Module3_1_Sampling,
  'analog-pulse': Module3_2_PulseModulation,
  '3.2': Module3_2_PulseModulation,
  '02': Module3_2_PulseModulation,
  'quantization-pcm': Module3_3_QuantizationPCM,
  '3.3': Module3_3_QuantizationPCM,
  '03': Module3_3_QuantizationPCM,
  'line-coding': Module3_4_LineCoding,
  '3.4': Module3_4_LineCoding,
  '04': Module3_4_LineCoding,
  'iq-constellation': Module3_5_IQConstellation,
  '3.5': Module3_5_IQConstellation,
  '05': Module3_5_IQConstellation,
  'binary-passband': Module3_6_BinaryPassband,
  '3.6': Module3_6_BinaryPassband,
  '06': Module3_6_BinaryPassband,
  'm-ary-passband': Module3_7_MaryPassband,
  '3.7': Module3_7_MaryPassband,
  '07': Module3_7_MaryPassband,
  'qpsk-qam': Module3_8_QpskQam,
  '3.8': Module3_8_QpskQam,
  '08': Module3_8_QpskQam,
};
